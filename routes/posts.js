'use strict';

const express = require('express');
const { Author, Post, Sequelize } = require('../models');
const authenticate = require('../middleware/authenticate');
const {
  parseId,
  normalizeSingleLine,
  escapeLikePattern
} = require('../utils/validation');

const { Op } = Sequelize;
const router = express.Router();
const authorInclude = { model: Author, as: 'author' };

const MAX_TITLE_LENGTH = 200;
const MAX_CONTENT_LENGTH = 50000;

async function findAuthor(authorId) {
  return Author.findByPk(authorId);
}

router.post('/', authenticate, async (req, res, next) => {
  try {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const title = normalizeSingleLine(body.title);
    const content = typeof body.content === 'string' ? body.content.trim() : '';
    const authorId = parseId(body.authorId);

    if (!title || !content || !authorId) {
      return res.status(400).json({ error: 'title, content y authorId son requeridos' });
    }
    if (title.length > MAX_TITLE_LENGTH) {
      return res.status(400).json({ error: `title no puede exceder ${MAX_TITLE_LENGTH} caracteres` });
    }
    if (content.length > MAX_CONTENT_LENGTH) {
      return res.status(400).json({ error: `content no puede exceder ${MAX_CONTENT_LENGTH} caracteres` });
    }

    if (!await findAuthor(authorId)) {
      return res.status(404).json({ error: 'Autor no encontrado' });
    }

    const post = await Post.create({
      title,
      content: body.content.trim(),
      authorId
    });
    return res.status(201).json(post);
  } catch (error) {
    return next(error);
  }
});

router.get('/', async (req, res, next) => {
  try {
    const where = {};

    if (req.query.authorId !== undefined && req.query.authorId !== '') {
      if (Array.isArray(req.query.authorId)) {
        return res.status(400).json({ error: 'authorId inválido' });
      }
      const authorId = parseId(req.query.authorId);
      if (!authorId) {
        return res.status(400).json({ error: 'authorId inválido' });
      }
      where.authorId = authorId;
    }

    if (req.query.q !== undefined && req.query.q !== '') {
      if (typeof req.query.q !== 'string' || req.query.q.length > 120) {
        return res.status(400).json({ error: 'Parámetro de búsqueda inválido' });
      }
      const normalizedQuery = req.query.q.trim().toLowerCase();
      if (normalizedQuery) {
        const pattern = `%${escapeLikePattern(normalizedQuery)}%`;
        where[Op.or] = [
          Sequelize.where(Sequelize.fn('LOWER', Sequelize.col('Post.title')), { [Op.like]: pattern }),
          Sequelize.where(Sequelize.fn('LOWER', Sequelize.col('Post.content')), { [Op.like]: pattern })
        ];
      }
    }

    const posts = await Post.findAll({
      where,
      include: [authorInclude],
      order: [['id', 'ASC']]
    });
    return res.json(posts);
  } catch (error) {
    return next(error);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'id inválido' });
    }

    const post = await Post.findByPk(id, { include: [authorInclude] });
    if (!post) {
      return res.status(404).json({ error: 'Publicación no encontrada' });
    }

    return res.json(post);
  } catch (error) {
    return next(error);
  }
});

async function updatePostHandler(req, res, next) {
  try {
    const id = parseId(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'id inválido' });
    }

    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const updates = {};

    if (Object.prototype.hasOwnProperty.call(body, 'title')) {
      const title = normalizeSingleLine(body.title);
      if (!title) {
        return res.status(400).json({ error: 'title debe ser un texto no vacío' });
      }
      if (title.length > MAX_TITLE_LENGTH) {
        return res.status(400).json({ error: `title no puede exceder ${MAX_TITLE_LENGTH} caracteres` });
      }
      updates.title = title;
    }

    if (Object.prototype.hasOwnProperty.call(body, 'content')) {
      const content = typeof body.content === 'string' ? body.content.trim() : '';
      if (!content) {
        return res.status(400).json({ error: 'content debe ser un texto no vacío' });
      }
      if (content.length > MAX_CONTENT_LENGTH) {
        return res.status(400).json({ error: `content no puede exceder ${MAX_CONTENT_LENGTH} caracteres` });
      }
      updates.content = content;
    }

    if (Object.prototype.hasOwnProperty.call(body, 'authorId')) {
      const authorId = parseId(body.authorId);
      if (!authorId) {
        return res.status(400).json({ error: 'authorId inválido' });
      }
      if (!await findAuthor(authorId)) {
        return res.status(404).json({ error: 'Autor no encontrado' });
      }
      updates.authorId = authorId;
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ error: 'Indica al menos un campo para actualizar' });
    }

    const post = await Post.findByPk(id);
    if (!post) {
      return res.status(404).json({ error: 'Publicación no encontrada' });
    }

    await post.update(updates);
    return res.json(post);
  } catch (error) {
    return next(error);
  }
}

router.patch('/:id', authenticate, updatePostHandler);
router.put('/:id', authenticate, updatePostHandler);

router.delete('/:id', authenticate, async (req, res, next) => {
  try {
    const id = parseId(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'id inválido' });
    }

    const post = await Post.findByPk(id);
    if (!post) {
      return res.status(404).json({ error: 'Publicación no encontrada' });
    }

    await post.destroy();
    return res.status(204).end();
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
