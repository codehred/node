'use strict';

const express = require('express');
const { Author, Post } = require('../models');
const authenticate = require('../middleware/authenticate');
const router = express.Router();
const authorInclude = { model: Author, as: 'author' };

function parseId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

async function findAuthor(authorId) {
  return Author.findByPk(authorId);
}

router.post('/', authenticate, async (req, res) => {
  const body = req.body || {};
  const authorId = parseId(body.authorId);
  if (
    typeof body.title !== 'string' || !body.title.trim() ||
    typeof body.content !== 'string' || !body.content.trim() ||
    !authorId
  ) {
    return res.status(400).json({ error: 'title, content y authorId son requeridos' });
  }

  if (!await findAuthor(authorId)) {
    return res.status(404).json({ error: 'Autor no encontrado' });
  }

  const post = await Post.create({
    title: body.title.trim(),
    content: body.content,
    authorId
  });
  return res.status(201).json(post);
});

router.get('/', async (req, res) => {
  const posts = await Post.findAll({
    include: [authorInclude],
    order: [['id', 'ASC']]
  });
  return res.json(posts);
});

router.get('/:id', async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    return res.status(400).json({ error: 'id inválido' });
  }

  const post = await Post.findByPk(id, { include: [authorInclude] });
  if (!post) {
    return res.status(404).json({ error: 'Publicación no encontrada' });
  }

  return res.json(post);
});

router.patch('/:id', authenticate, async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    return res.status(400).json({ error: 'id inválido' });
  }

  const body = req.body || {};
  const updates = {};
  if (Object.prototype.hasOwnProperty.call(body, 'title')) {
    if (typeof body.title !== 'string' || !body.title.trim()) {
      return res.status(400).json({ error: 'title debe ser un texto no vacío' });
    }
    updates.title = body.title.trim();
  }
  if (Object.prototype.hasOwnProperty.call(body, 'content')) {
    if (typeof body.content !== 'string' || !body.content.trim()) {
      return res.status(400).json({ error: 'content debe ser un texto no vacío' });
    }
    updates.content = body.content;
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
});

router.delete('/:id', authenticate, async (req, res) => {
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
});

module.exports = router;
