'use strict';

(function () {
  const TOKEN_STORAGE_KEY = 'hybridge_editorial_jwt';

  const state = {
    token: null,
    user: null,
    authors: [],
    posts: [],
    currentView: 'portada',
    currentPostId: null,
    selectedAuthorFilter: null,
    searchQuery: '',
    sortOrder: 'desc',
    authMode: 'login',
    pendingDeleteKey: null
  };

  /* Safe DOM Builder — Zero innerHTML with untrusted data (100% DOM-XSS immune) */
  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'className') {
        node.className = value;
      } else if (key === 'text') {
        node.textContent = String(value);
      } else if (key.startsWith('on') && typeof value === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else if (key === 'dataset' && typeof value === 'object') {
        for (const [dk, dv] of Object.entries(value)) {
          node.dataset[dk] = String(dv);
        }
      } else {
        node.setAttribute(key, String(value));
      }
    }

    const list = Array.isArray(children) ? children : [children];
    for (const child of list) {
      if (child === null || child === undefined || child === false) continue;
      if (typeof child === 'string' || typeof child === 'number') {
        node.appendChild(document.createTextNode(String(child)));
      } else {
        node.appendChild(child);
      }
    }
    return node;
  }

  function clearNode(node) {
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function getInitials(name) {
    const parts = String(name || 'Firma').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'HB';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function estimateReadingStats(text) {
    const clean = String(text || '').trim();
    const words = clean ? clean.split(/\s+/).length : 0;
    const minutes = Math.max(1, Math.ceil(words / 200));
    return { words, minutes };
  }

  function formatDate(isoString) {
    if (!isoString) return 'EDICIÓN ACTUAL';
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return 'EDICIÓN ACTUAL';
    return d.toLocaleDateString('es-MX', {
      year: 'numeric',
      month: 'short',
      day: '2-digit'
    }).toUpperCase();
  }

  function splitParagraphs(content) {
    return String(content || '')
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean);
  }

  function makeExcerpt(content, maxLen = 210) {
    const flat = String(content || '').replace(/\s+/g, ' ').trim();
    if (flat.length <= maxLen) return flat;
    return `${flat.slice(0, maxLen).trimEnd()}…`;
  }

  function showToast(message, isError = false) {
    const region = document.getElementById('toast-region');
    const toast = el('div', {
      className: isError ? 'toast-item is-error' : 'toast-item',
      text: message
    });
    region.appendChild(toast);
    setTimeout(() => {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    }, 4200);
  }

  /* Storage helpers */
  function saveToken(token) {
    state.token = token;
    try {
      if (token) {
        window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
      } else {
        window.localStorage.removeItem(TOKEN_STORAGE_KEY);
      }
    } catch (_) {
      // Ignore private browsing storage restrictions
    }
  }

  function loadStoredToken() {
    try {
      return window.localStorage.getItem(TOKEN_STORAGE_KEY);
    } catch (_) {
      return null;
    }
  }

  /* API Client */
  async function apiFetch(path, { method = 'GET', body, auth = true } = {}) {
    const headers = { Accept: 'application/json' };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (auth && state.token) {
      headers.Authorization = `Bearer ${state.token}`;
    }

    const response = await fetch(path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });

    if (response.status === 204) {
      return null;
    }

    let payload = null;
    try {
      payload = await response.json();
    } catch (_) {
      payload = null;
    }

    if (!response.ok) {
      if (response.status === 401 && auth && state.token && path !== '/api/auth/login') {
        saveToken(null);
        state.user = null;
        renderAuthHeader();
        renderComposerGuard();
      }
      const errMessage = (payload && payload.error) || `Error HTTP ${response.status}`;
      const err = new Error(errMessage);
      err.status = response.status;
      throw err;
    }

    return payload;
  }

  /* Data Loading */
  async function refreshEditorialData() {
    const dot = document.getElementById('api-status-dot');
    try {
      const [authors, posts] = await Promise.all([
        apiFetch('/api/authors', { auth: false }),
        apiFetch('/api/posts', { auth: false })
      ]);
      state.authors = Array.isArray(authors) ? authors : [];
      state.posts = Array.isArray(posts) ? posts : [];
      dot.classList.remove('is-offline');
      updateEditionStrip();
      renderAll();
    } catch (error) {
      dot.classList.add('is-offline');
      showToast(`No se pudo sincronizar con la API: ${error.message}`, true);
    }
  }

  async function restoreSession() {
    const saved = loadStoredToken();
    if (!saved) {
      renderAuthHeader();
      renderComposerGuard();
      return;
    }
    state.token = saved;
    try {
      const data = await apiFetch('/api/auth/me');
      state.user = data && data.user ? data.user : null;
    } catch (_) {
      saveToken(null);
      state.user = null;
    }
    renderAuthHeader();
    renderComposerGuard();
  }

  function updateEditionStrip() {
    const dateNode = document.getElementById('edition-date');
    const statsNode = document.getElementById('edition-stats');
    const now = new Date();
    dateNode.textContent = now.toLocaleDateString('es-MX', {
      weekday: 'short',
      year: 'numeric',
      month: 'short',
      day: '2-digit'
    }).toUpperCase();
    statsNode.textContent = `${state.posts.length} ENSAYOS · ${state.authors.length} FIRMAS`;
  }

  /* Author lookup */
  function resolveAuthorName(post) {
    if (post.author && post.author.name) return post.author.name;
    const found = state.authors.find((a) => a.id === post.authorId);
    return found ? found.name : 'Firma archivada';
  }

  /* Navigation & View Switching */
  function switchView(viewName, options = {}) {
    state.currentView = viewName;
    state.pendingDeleteKey = null;

    const views = ['portada', 'articulo', 'autores', 'redaccion'];
    for (const v of views) {
      const section = document.getElementById(`view-${v}`);
      if (section) {
        section.classList.toggle('is-hidden', v !== viewName);
      }
    }

    document.querySelectorAll('.nav-tab').forEach((btn) => {
      const target = btn.dataset.nav;
      const isMatch = target === viewName || (viewName === 'articulo' && target === 'portada');
      btn.classList.toggle('is-active', isMatch);
    });

    if (viewName === 'articulo' && options.postId) {
      state.currentPostId = options.postId;
      renderArticleView(options.postId);
    } else if (viewName === 'redaccion') {
      renderComposerSelect();
      renderComposerGuard();
      updateLivePreview();
    } else if (viewName === 'autores') {
      renderAuthorsDirectory();
    } else if (viewName === 'portada') {
      renderPortada();
    }

    if (!options.skipScroll) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  /* Render Auth Bar */
  function renderAuthHeader() {
    const bar = document.getElementById('header-auth-bar');
    const lockTag = document.getElementById('nav-lock-tag');
    clearNode(bar);

    if (state.user && state.token) {
      lockTag.textContent = 'ACTIVO';
      lockTag.classList.add('is-unlocked');

      const badge = el('span', { className: 'user-badge' }, [
        el('span', { className: 'user-badge-dot', 'aria-hidden': 'true' }),
        el('span', { text: state.user.name })
      ]);

      const composeBtn = el('button', {
        type: 'button',
        className: 'btn btn-primary btn-sm',
        text: 'Nuevo ensayo',
        onClick: () => {
          resetPostComposer();
          switchView('redaccion');
        }
      });

      const logoutBtn = el('button', {
        type: 'button',
        className: 'btn btn-ghost btn-sm',
        text: 'Salir',
        onClick: handleLogout
      });

      bar.appendChild(badge);
      bar.appendChild(composeBtn);
      bar.appendChild(logoutBtn);
    } else {
      lockTag.textContent = 'JWT';
      lockTag.classList.remove('is-unlocked');

      bar.appendChild(el('button', {
        type: 'button',
        className: 'btn btn-ghost btn-sm',
        text: 'Iniciar sesión',
        onClick: () => openAuthModal('login')
      }));
      bar.appendChild(el('button', {
        type: 'button',
        className: 'btn btn-primary btn-sm',
        text: 'Crear cuenta',
        onClick: () => openAuthModal('signup')
      }));
    }
  }

  /* Render Portada (Lead Story + Index Rail + Filterable Archive Grid) */
  function getOrderedPosts() {
    const copy = [...state.posts];
    copy.sort((a, b) => (state.sortOrder === 'desc' ? b.id - a.id : a.id - b.id));
    return copy;
  }

  function getFilteredPosts() {
    const query = state.searchQuery.trim().toLowerCase();
    return getOrderedPosts().filter((post) => {
      if (state.selectedAuthorFilter && post.authorId !== state.selectedAuthorFilter) {
        return false;
      }
      if (!query) return true;
      const authorName = resolveAuthorName(post).toLowerCase();
      return (
        String(post.title || '').toLowerCase().includes(query) ||
        String(post.content || '').toLowerCase().includes(query) ||
        authorName.includes(query)
      );
    });
  }

  function renderPortada() {
    renderHeroLead();
    renderAuthorChips();
    renderPostsGrid();
  }

  function renderHeroLead() {
    const heroRegion = document.getElementById('hero-region');
    clearNode(heroRegion);

    const ordered = [...state.posts].sort((a, b) => b.id - a.id);
    if (ordered.length === 0) {
      const emptyBox = el('div', { className: 'empty-edition' }, [
        el('span', { className: 'edition-pill', text: 'EDICIÓN Nº 00 · EN CIERRE' }),
        el('h2', { className: 'display-title', text: 'La rotativa está lista para el primer ensayo' }),
        el('p', {
          className: 'lead-excerpt',
          text: 'Autentícate con Passport.js para dar de alta la primera firma del consejo editorial y publicar el artículo inaugural de esta edición.'
        }),
        el('div', { className: 'form-actions' }, [
          el('button', {
            type: 'button',
            className: 'btn btn-primary',
            text: state.user ? 'Ir a Mesa de Redacción' : 'Iniciar sesión para publicar',
            onClick: () => {
              if (state.user) {
                switchView('redaccion');
              } else {
                openAuthModal('login');
              }
            }
          }),
          el('button', {
            type: 'button',
            className: 'btn btn-secondary',
            text: 'Ver directorio de firmas',
            onClick: () => switchView('autores')
          })
        ])
      ]);
      heroRegion.appendChild(emptyBox);
      return;
    }

    const lead = ordered[0];
    const leadAuthor = resolveAuthorName(lead);
    const leadStats = estimateReadingStats(lead.content);

    const leadCard = el('article', { className: 'lead-story' }, [
      el('div', {}, [
        el('div', { className: 'lead-tag-row' }, [
          el('span', { className: 'edition-pill', text: 'ARTÍCULO DE PORTADA' }),
          el('span', {
            className: 'mono-meta',
            text: `Nº ${String(lead.id).padStart(2, '0')} · ${leadStats.minutes} MIN LECTURA`
          })
        ]),
        el('h2', { className: 'lead-title' }, [
          el('a', {
            href: `#post-${lead.id}`,
            className: 'lead-title-link',
            text: lead.title,
            onClick: (e) => {
              e.preventDefault();
              switchView('articulo', { postId: lead.id });
            }
          })
        ]),
        el('p', { className: 'lead-excerpt', text: makeExcerpt(lead.content, 280) })
      ]),
      el('div', { className: 'byline-row' }, [
        el('div', { className: 'byline-author' }, [
          el('span', { className: 'author-avatar', text: getInitials(leadAuthor) }),
          el('div', {}, [
            el('span', { className: 'byline-name', text: leadAuthor }),
            el('span', { className: 'mono-meta', text: formatDate(lead.createdAt) })
          ])
        ]),
        el('button', {
          type: 'button',
          className: 'btn btn-primary btn-sm',
          text: 'Leer ensayo',
          onClick: () => switchView('articulo', { postId: lead.id })
        })
      ])
    ]);

    const sideItems = ordered.slice(0, 5).map((item, idx) =>
      el('li', { className: 'index-item' }, [
        el('span', { className: 'index-num', text: String(idx + 1).padStart(2, '0') }),
        el('div', {}, [
          el('button', {
            type: 'button',
            className: 'index-link',
            text: item.title,
            onClick: () => switchView('articulo', { postId: item.id })
          }),
          el('span', {
            className: 'index-byline',
            text: `${resolveAuthorName(item).toUpperCase()} · ${estimateReadingStats(item.content).minutes} MIN`
          })
        ])
      ])
    );

    const indexCard = el('aside', { className: 'edition-index-card', 'aria-label': 'Sumario de edición' }, [
      el('div', { className: 'index-header' }, [
        el('span', { className: 'overline', text: 'SUMARIO DE EDICIÓN' }),
        el('h3', { className: 'subhead', text: 'En este número' })
      ]),
      el('ol', { className: 'index-list' }, sideItems)
    ]);

    heroRegion.appendChild(el('div', { className: 'hero-grid' }, [leadCard, indexCard]));
  }

  function renderAuthorChips() {
    const chipBar = document.getElementById('author-filter-chips');
    clearNode(chipBar);

    chipBar.appendChild(el('button', {
      type: 'button',
      className: state.selectedAuthorFilter === null ? 'filter-chip is-selected' : 'filter-chip',
      text: `Todas las firmas (${state.posts.length})`,
      onClick: () => {
        state.selectedAuthorFilter = null;
        renderAuthorChips();
        renderPostsGrid();
      }
    }));

    for (const author of state.authors) {
      const count = state.posts.filter((p) => p.authorId === author.id).length;
      chipBar.appendChild(el('button', {
        type: 'button',
        className: state.selectedAuthorFilter === author.id ? 'filter-chip is-selected' : 'filter-chip',
        text: `${author.name} (${count})`,
        onClick: () => {
          state.selectedAuthorFilter = state.selectedAuthorFilter === author.id ? null : author.id;
          renderAuthorChips();
          renderPostsGrid();
        }
      }));
    }
  }

  function renderPostsGrid() {
    const gridRegion = document.getElementById('posts-grid-region');
    clearNode(gridRegion);

    const filtered = getFilteredPosts();
    if (filtered.length === 0) {
      gridRegion.appendChild(el('div', { className: 'card' }, [
        el('span', { className: 'overline', text: 'SIN COINCIDENCIAS' }),
        el('p', {
          text: state.posts.length === 0
            ? 'Todavía no hay ensayos publicados en la base de datos.'
            : 'Ningún ensayo coincide con el filtro actual.'
        })
      ]));
      return;
    }

    const cards = filtered.map((post) => {
      const authorName = resolveAuthorName(post);
      const stats = estimateReadingStats(post.content);
      const deleteKey = `post-card-${post.id}`;
      const isConfirming = state.pendingDeleteKey === deleteKey;

      const actionButtons = [
        el('button', {
          type: 'button',
          className: 'btn btn-secondary btn-sm',
          text: 'Leer',
          onClick: () => switchView('articulo', { postId: post.id })
        })
      ];

      if (state.user) {
        actionButtons.push(el('button', {
          type: 'button',
          className: 'btn btn-ghost btn-sm',
          text: 'Editar',
          onClick: () => startEditingPost(post)
        }));
        actionButtons.push(el('button', {
          type: 'button',
          className: isConfirming ? 'btn btn-danger btn-sm is-confirming' : 'btn btn-danger btn-sm',
          text: isConfirming ? 'Confirmar' : 'Eliminar',
          onClick: () => handleDeletePost(post.id, deleteKey)
        }));
      }

      return el('article', { className: 'post-card' }, [
        el('div', {}, [
          el('div', { className: 'post-card-top' }, [
            el('span', { className: 'overline', text: authorName }),
            el('span', {
              className: 'mono-meta',
              text: `Nº ${String(post.id).padStart(2, '0')} · ${stats.minutes} MIN`
            })
          ]),
          el('h3', { className: 'post-card-title' }, [
            el('button', {
              type: 'button',
              className: 'post-card-title-btn',
              text: post.title,
              onClick: () => switchView('articulo', { postId: post.id })
            })
          ]),
          el('p', { className: 'post-card-excerpt', text: makeExcerpt(post.content, 180) })
        ]),
        el('div', { className: 'post-card-footer' }, [
          el('span', { className: 'mono-meta', text: formatDate(post.createdAt) }),
          el('div', { className: 'post-card-actions' }, actionButtons)
        ])
      ]);
    });

    gridRegion.appendChild(el('div', { className: 'posts-grid' }, cards));
  }

  /* Render Single Article View */
  function renderArticleView(postId) {
    const container = document.getElementById('article-reader-content');
    const ownerActions = document.getElementById('article-owner-actions');
    clearNode(container);
    clearNode(ownerActions);

    const post = state.posts.find((p) => p.id === Number(postId));
    if (!post) {
      container.appendChild(el('p', { text: 'La publicación solicitada no existe o fue eliminada.' }));
      return;
    }

    const authorName = resolveAuthorName(post);
    const stats = estimateReadingStats(post.content);
    const paragraphs = splitParagraphs(post.content);

    if (state.user) {
      const deleteKey = `article-${post.id}`;
      const isConfirming = state.pendingDeleteKey === deleteKey;

      ownerActions.appendChild(el('button', {
        type: 'button',
        className: 'btn btn-secondary btn-sm',
        text: 'Editar ensayo',
        onClick: () => startEditingPost(post)
      }));
      ownerActions.appendChild(el('button', {
        type: 'button',
        className: isConfirming ? 'btn btn-danger btn-sm is-confirming' : 'btn btn-danger btn-sm',
        text: isConfirming ? 'Confirmar baja' : 'Eliminar ensayo',
        onClick: () => handleDeletePost(post.id, deleteKey)
      }));
    }

    const header = el('header', { className: 'article-header' }, [
      el('span', {
        className: 'overline',
        text: `ENSAYO Nº ${String(post.id).padStart(2, '0')} · ${stats.words} PALABRAS · ${stats.minutes} MIN DE LECTURA`
      }),
      el('h1', { id: 'article-view-title', className: 'article-headline', text: post.title }),
      el('div', { className: 'byline-row' }, [
        el('div', { className: 'byline-author' }, [
          el('span', { className: 'author-avatar author-avatar-lg', text: getInitials(authorName) }),
          el('div', {}, [
            el('span', { className: 'byline-name', text: authorName }),
            el('span', { className: 'mono-meta', text: `PUBLICADO: ${formatDate(post.createdAt)}` })
          ])
        ]),
        el('button', {
          type: 'button',
          className: 'filter-chip',
          text: 'Ver más de esta firma',
          onClick: () => {
            state.selectedAuthorFilter = post.authorId;
            switchView('portada');
          }
        })
      ])
    ]);

    const proseNodes = [];
    paragraphs.forEach((para, index) => {
      proseNodes.push(el('p', {
        className: index === 0 ? 'lede-paragraph' : '',
        text: para
      }));
      if (index === 0 && paragraphs.length > 1 && paragraphs[1].length >= 60) {
        const pullSentence = paragraphs[1].split(/(?<=[.!?])\s+/)[0] || paragraphs[1];
        proseNodes.push(el('blockquote', {
          className: 'editorial-pullquote',
          text: `“${makeExcerpt(pullSentence, 190)}”`
        }));
      }
    });

    container.appendChild(header);
    container.appendChild(el('div', { className: 'article-prose' }, proseNodes));
  }

  /* Render Authors Directory & Protected CRUD */
  function renderAuthorsDirectory() {
    const listRegion = document.getElementById('authors-list-region');
    const hint = document.getElementById('author-auth-hint');
    clearNode(listRegion);

    hint.textContent = state.user
      ? `Sesión activa como ${state.user.name}. Puedes crear, renombrar o eliminar firmas.`
      : 'Modo lectura. Si intentas guardar sin sesión, se solicitará tu acceso con Passport JWT.';

    if (state.authors.length === 0) {
      listRegion.appendChild(el('div', { className: 'card' }, [
        el('span', { className: 'overline', text: 'CATÁLOGO VACÍO' }),
        el('p', { text: 'No hay firmas registradas aún. Registra el primer autor en el panel lateral.' })
      ]));
      return;
    }

    const rows = state.authors.map((author) => {
      const count = state.posts.filter((p) => p.authorId === author.id).length;
      const deleteKey = `author-${author.id}`;
      const isConfirming = state.pendingDeleteKey === deleteKey;

      const actions = [
        el('button', {
          type: 'button',
          className: 'btn btn-secondary btn-sm',
          text: `Ver ensayos (${count})`,
          onClick: () => {
            state.selectedAuthorFilter = author.id;
            switchView('portada');
          }
        })
      ];

      if (state.user) {
        actions.push(el('button', {
          type: 'button',
          className: 'btn btn-ghost btn-sm',
          text: 'Editar',
          onClick: () => startEditingAuthor(author)
        }));
        actions.push(el('button', {
          type: 'button',
          className: isConfirming ? 'btn btn-danger btn-sm is-confirming' : 'btn btn-danger btn-sm',
          text: isConfirming ? 'Confirmar baja' : 'Eliminar',
          onClick: () => handleDeleteAuthor(author.id, deleteKey)
        }));
      }

      return el('div', { className: 'author-row' }, [
        el('div', { className: 'author-row-main' }, [
          el('span', { className: 'author-avatar author-avatar-lg', text: getInitials(author.name) }),
          el('div', {}, [
            el('h3', { className: 'author-row-name', text: author.name }),
            el('span', {
              className: 'mono-meta',
              text: `ID #${author.id} · ${count} ${count === 1 ? 'PUBLICACIÓN' : 'PUBLICACIONES'}`
            })
          ])
        ]),
        el('div', { className: 'author-row-actions' }, actions)
      ]);
    });

    listRegion.appendChild(el('div', { className: 'authors-list' }, rows));
  }

  function startEditingAuthor(author) {
    document.getElementById('author-edit-id').value = String(author.id);
    document.getElementById('author-name-input').value = author.name;
    document.getElementById('author-form-title').textContent = `Editar firma #${author.id}`;
    document.getElementById('author-submit-btn').textContent = 'Actualizar firma';
    document.getElementById('author-cancel-edit-btn').classList.remove('is-hidden');
    document.getElementById('author-form-error').textContent = '';
    document.getElementById('author-name-input').focus();
  }

  function resetAuthorForm() {
    document.getElementById('author-edit-id').value = '';
    document.getElementById('author-name-input').value = '';
    document.getElementById('author-form-title').textContent = 'Registrar nueva firma';
    document.getElementById('author-submit-btn').textContent = 'Guardar firma';
    document.getElementById('author-cancel-edit-btn').classList.add('is-hidden');
    document.getElementById('author-form-error').textContent = '';
  }

  async function handleAuthorFormSubmit(event) {
    event.preventDefault();
    const errorNode = document.getElementById('author-form-error');
    errorNode.textContent = '';

    if (!state.token) {
      openAuthModal('login');
      return;
    }

    const editId = document.getElementById('author-edit-id').value.trim();
    const name = document.getElementById('author-name-input').value.trim();

    if (!name) {
      errorNode.textContent = 'Ingresa el nombre del autor.';
      return;
    }

    const submitBtn = document.getElementById('author-submit-btn');
    submitBtn.disabled = true;

    try {
      if (editId) {
        await apiFetch(`/api/authors/${editId}`, {
          method: 'PATCH',
          body: { name }
        });
        showToast('Firma actualizada correctamente.');
      } else {
        await apiFetch('/api/authors', {
          method: 'POST',
          body: { name }
        });
        showToast('Nueva firma registrada en el catálogo.');
      }
      resetAuthorForm();
      await refreshEditorialData();
    } catch (error) {
      errorNode.textContent = error.message;
    } finally {
      submitBtn.disabled = false;
    }
  }

  async function handleDeleteAuthor(authorId, deleteKey) {
    if (!state.token) {
      openAuthModal('login');
      return;
    }
    if (state.pendingDeleteKey !== deleteKey) {
      state.pendingDeleteKey = deleteKey;
      renderAuthorsDirectory();
      return;
    }

    state.pendingDeleteKey = null;
    try {
      await apiFetch(`/api/authors/${authorId}`, { method: 'DELETE' });
      if (state.selectedAuthorFilter === authorId) {
        state.selectedAuthorFilter = null;
      }
      showToast('Firma eliminada del catálogo.');
      await refreshEditorialData();
    } catch (error) {
      showToast(error.message, true);
    }
  }

  /* Composer (Mesa de Redacción — Posts CRUD) */
  function renderComposerGuard() {
    const banner = document.getElementById('composer-guard-banner');
    const isAuthenticated = Boolean(state.user && state.token);
    banner.classList.toggle('is-hidden', isAuthenticated);
  }

  function renderComposerSelect(selectedId) {
    const select = document.getElementById('post-author-select');
    const previousValue = selectedId !== undefined ? String(selectedId) : select.value;
    clearNode(select);

    select.appendChild(el('option', {
      value: '',
      text: state.authors.length === 0 ? 'Primero registra una firma...' : 'Selecciona una firma...'
    }));

    for (const author of state.authors) {
      const opt = el('option', { value: String(author.id), text: author.name });
      if (String(author.id) === previousValue) {
        opt.selected = true;
      }
      select.appendChild(opt);
    }
  }

  function updateLivePreview() {
    const title = document.getElementById('post-title-input').value.trim();
    const content = document.getElementById('post-content-input').value;
    const authorId = Number(document.getElementById('post-author-select').value);
    const author = state.authors.find((a) => a.id === authorId);

    document.getElementById('title-char-count').textContent = `${title.length} / 200`;
    const stats = estimateReadingStats(content);
    document.getElementById('content-word-count').textContent =
      `${stats.words} palabras · ${stats.minutes} min lectura`;

    const preview = document.getElementById('composer-live-preview');
    clearNode(preview);

    preview.appendChild(el('span', {
      className: 'overline',
      text: author ? author.name : 'FIRMA POR ASIGNAR'
    }));
    preview.appendChild(el('h3', {
      className: 'preview-title',
      text: title || 'El titular de tu ensayo aparecerá aquí'
    }));

    const paragraphs = splitParagraphs(content);
    if (paragraphs.length === 0) {
      preview.appendChild(el('p', {
        className: 'preview-paragraph',
        text: 'Comienza a redactar para revisar el ritmo tipográfico, la extensión de los párrafos y la cita destacada.'
      }));
      return;
    }

    paragraphs.slice(0, 4).forEach((para, idx) => {
      preview.appendChild(el('p', { className: 'preview-paragraph', text: para }));
      if (idx === 0 && paragraphs.length > 1 && paragraphs[1].length >= 60) {
        preview.appendChild(el('blockquote', {
          className: 'editorial-pullquote',
          text: `“${makeExcerpt(paragraphs[1], 140)}”`
        }));
      }
    });
  }

  function startEditingPost(post) {
    switchView('redaccion');
    document.getElementById('post-edit-id').value = String(post.id);
    document.getElementById('post-title-input').value = post.title;
    document.getElementById('post-content-input').value = post.content;
    renderComposerSelect(post.authorId);
    document.getElementById('redaccion-heading').textContent = `Editando ensayo #${post.id}`;
    document.getElementById('composer-mode-overline').textContent = 'MODO EDICIÓN · PATCH /API/POSTS/:ID';
    document.getElementById('post-submit-btn').textContent = 'Guardar cambios';
    document.getElementById('post-cancel-edit-btn').classList.remove('is-hidden');
    document.getElementById('btn-reset-composer').classList.remove('is-hidden');
    document.getElementById('post-form-error').textContent = '';
    updateLivePreview();
  }

  function resetPostComposer() {
    document.getElementById('post-edit-id').value = '';
    document.getElementById('post-title-input').value = '';
    document.getElementById('post-content-input').value = '';
    document.getElementById('post-author-select').value = '';
    document.getElementById('redaccion-heading').textContent = 'Nuevo ensayo';
    document.getElementById('composer-mode-overline').textContent = 'MESA DE REDACCIÓN · RUTA PROTEGIDA';
    document.getElementById('post-submit-btn').textContent = 'Publicar en portada';
    document.getElementById('post-cancel-edit-btn').classList.add('is-hidden');
    document.getElementById('btn-reset-composer').classList.add('is-hidden');
    document.getElementById('post-form-error').textContent = '';
    updateLivePreview();
  }

  async function handleQuickAuthorCreate() {
    if (!state.token) {
      openAuthModal('login');
      return;
    }
    const input = document.getElementById('quick-author-input');
    const name = input.value.trim();
    if (!name) {
      showToast('Escribe el nombre de la nueva firma.', true);
      return;
    }

    try {
      const created = await apiFetch('/api/authors', {
        method: 'POST',
        body: { name }
      });
      input.value = '';
      document.getElementById('quick-author-box').classList.add('is-hidden');
      await refreshEditorialData();
      renderComposerSelect(created.id);
      updateLivePreview();
      showToast(`Firma "${created.name}" creada y seleccionada.`);
    } catch (error) {
      showToast(error.message, true);
    }
  }

  async function handlePostFormSubmit(event) {
    event.preventDefault();
    const errorNode = document.getElementById('post-form-error');
    errorNode.textContent = '';

    if (!state.token) {
      openAuthModal('login');
      return;
    }

    const editId = document.getElementById('post-edit-id').value.trim();
    const authorId = Number(document.getElementById('post-author-select').value);
    const title = document.getElementById('post-title-input').value.trim();
    const content = document.getElementById('post-content-input').value.trim();

    if (!authorId || !title || !content) {
      errorNode.textContent = 'Selecciona una firma y completa tanto el titular como el cuerpo del ensayo.';
      return;
    }

    const submitBtn = document.getElementById('post-submit-btn');
    submitBtn.disabled = true;

    try {
      let savedPost;
      if (editId) {
        savedPost = await apiFetch(`/api/posts/${editId}`, {
          method: 'PATCH',
          body: { title, content, authorId }
        });
        showToast('Ensayo actualizado.');
      } else {
        savedPost = await apiFetch('/api/posts', {
          method: 'POST',
          body: { title, content, authorId }
        });
        showToast('Ensayo publicado en portada.');
      }
      resetPostComposer();
      await refreshEditorialData();
      if (savedPost && savedPost.id) {
        switchView('articulo', { postId: savedPost.id });
      } else {
        switchView('portada');
      }
    } catch (error) {
      errorNode.textContent = error.message;
    } finally {
      submitBtn.disabled = false;
    }
  }

  async function handleDeletePost(postId, deleteKey) {
    if (!state.token) {
      openAuthModal('login');
      return;
    }

    if (state.pendingDeleteKey !== deleteKey) {
      state.pendingDeleteKey = deleteKey;
      if (state.currentView === 'articulo') {
        renderArticleView(postId);
      } else {
        renderPostsGrid();
      }
      return;
    }

    state.pendingDeleteKey = null;
    try {
      await apiFetch(`/api/posts/${postId}`, { method: 'DELETE' });
      showToast('Publicación eliminada.');
      await refreshEditorialData();
      if (state.currentView === 'articulo') {
        switchView('portada');
      }
    } catch (error) {
      showToast(error.message, true);
    }
  }

  /* Auth Modal Logic */
  function setAuthMode(mode) {
    state.authMode = mode;
    const isSignup = mode === 'signup';
    document.getElementById('auth-modal-title').textContent = isSignup ? 'Crear cuenta editorial' : 'Iniciar sesión';
    document.getElementById('auth-name-group').classList.toggle('is-hidden', !isSignup);
    document.getElementById('auth-submit-btn').textContent = isSignup ? 'Registrar y entrar' : 'Entrar con JWT';
    document.getElementById('auth-password-input').setAttribute(
      'autocomplete',
      isSignup ? 'new-password' : 'current-password'
    );
    document.getElementById('auth-form-error').textContent = '';

    document.querySelectorAll('.auth-tab').forEach((tab) => {
      const active = tab.dataset.authMode === mode;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });
  }

  function openAuthModal(mode = 'login') {
    setAuthMode(mode);
    document.getElementById('auth-modal-backdrop').classList.remove('is-hidden');
    const targetInput = mode === 'signup' ? 'auth-name-input' : 'auth-email-input';
    document.getElementById(targetInput).focus();
  }

  function closeAuthModal() {
    document.getElementById('auth-modal-backdrop').classList.add('is-hidden');
    document.getElementById('auth-form-error').textContent = '';
  }

  async function handleAuthSubmit(event) {
    event.preventDefault();
    const errorNode = document.getElementById('auth-form-error');
    errorNode.textContent = '';

    const name = document.getElementById('auth-name-input').value.trim();
    const email = document.getElementById('auth-email-input').value.trim();
    const password = document.getElementById('auth-password-input').value;

    const submitBtn = document.getElementById('auth-submit-btn');
    submitBtn.disabled = true;

    try {
      if (state.authMode === 'signup') {
        await apiFetch('/api/auth/signup', {
          method: 'POST',
          auth: false,
          body: { name, email, password }
        });
      }

      const loginData = await apiFetch('/api/auth/login', {
        method: 'POST',
        auth: false,
        body: { email, password }
      });

      saveToken(loginData.token);
      state.user = loginData.user;
      document.getElementById('auth-form').reset();
      closeAuthModal();
      renderAll();
      showToast(`Sesión iniciada como ${loginData.user.name}.`);
    } catch (error) {
      errorNode.textContent = error.message;
    } finally {
      submitBtn.disabled = false;
    }
  }

  async function handleLogout() {
    try {
      if (state.token) {
        await apiFetch('/api/auth/logout', { method: 'POST' });
      }
    } catch (_) {
      // Ignore logout network failures and clear local credentials anyway
    }
    saveToken(null);
    state.user = null;
    renderAll();
    showToast('Sesión cerrada y token revocado.');
  }

  function renderAll() {
    renderAuthHeader();
    renderComposerGuard();
    renderComposerSelect();
    if (state.currentView === 'portada') {
      renderPortada();
    } else if (state.currentView === 'autores') {
      renderAuthorsDirectory();
    } else if (state.currentView === 'articulo' && state.currentPostId) {
      renderArticleView(state.currentPostId);
    } else if (state.currentView === 'redaccion') {
      updateLivePreview();
    }
  }

  /* Event Bindings */
  function bindEvents() {
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.nav));
    });

    document.getElementById('brand-home-link').addEventListener('click', (e) => {
      e.preventDefault();
      switchView('portada');
    });

    document.getElementById('btn-back-portada').addEventListener('click', () => switchView('portada'));
    document.getElementById('btn-hero-compose').addEventListener('click', () => {
      if (!state.user) {
        openAuthModal('login');
      } else {
        resetPostComposer();
        switchView('redaccion');
      }
    });

    document.getElementById('search-posts-input').addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      renderPostsGrid();
    });

    document.getElementById('btn-sort-toggle').addEventListener('click', (e) => {
      state.sortOrder = state.sortOrder === 'desc' ? 'asc' : 'desc';
      e.currentTarget.textContent = state.sortOrder === 'desc' ? 'Más recientes' : 'Más antiguos';
      renderPostsGrid();
    });

    document.getElementById('author-form').addEventListener('submit', handleAuthorFormSubmit);
    document.getElementById('author-cancel-edit-btn').addEventListener('click', resetAuthorForm);

    document.getElementById('post-form').addEventListener('submit', handlePostFormSubmit);
    document.getElementById('post-cancel-edit-btn').addEventListener('click', resetPostComposer);
    document.getElementById('btn-reset-composer').addEventListener('click', resetPostComposer);
    document.getElementById('post-title-input').addEventListener('input', updateLivePreview);
    document.getElementById('post-content-input').addEventListener('input', updateLivePreview);
    document.getElementById('post-author-select').addEventListener('change', updateLivePreview);

    document.getElementById('btn-quick-author').addEventListener('click', () => {
      const box = document.getElementById('quick-author-box');
      box.classList.toggle('is-hidden');
      if (!box.classList.contains('is-hidden')) {
        document.getElementById('quick-author-input').focus();
      }
    });
    document.getElementById('btn-save-quick-author').addEventListener('click', handleQuickAuthorCreate);

    document.getElementById('btn-guard-login').addEventListener('click', () => openAuthModal('login'));
    document.getElementById('btn-guard-signup').addEventListener('click', () => openAuthModal('signup'));

    document.getElementById('btn-close-auth-modal').addEventListener('click', closeAuthModal);
    document.getElementById('auth-modal-backdrop').addEventListener('click', (e) => {
      if (e.target.id === 'auth-modal-backdrop') closeAuthModal();
    });
    document.querySelectorAll('.auth-tab').forEach((tab) => {
      tab.addEventListener('click', () => setAuthMode(tab.dataset.authMode));
    });
    document.getElementById('auth-form').addEventListener('submit', handleAuthSubmit);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const modal = document.getElementById('auth-modal-backdrop');
        if (!modal.classList.contains('is-hidden')) {
          closeAuthModal();
        }
      }
    });
  }

  async function init() {
    bindEvents();
    updateEditionStrip();
    await restoreSession();
    await refreshEditorialData();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
