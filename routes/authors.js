'use strict';

const express = require('express');
const { Author } = require('../models');
const authenticate = require('../middleware/authenticate');
const router = express.Router();

function parseId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

router.post('/', authenticate, async (req, res) => {
  const name = req.body && req.body.name;
  if (typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ error: 'name es requerido' });
  }

  const author = await Author.create({ name: name.trim() });
  return res.status(201).json(author);
});

router.get('/', async (req, res) => {
  const authors = await Author.findAll({ order: [['id', 'ASC']] });
  return res.json(authors);
});

router.get('/:id', async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    return res.status(400).json({ error: 'id inválido' });
  }

  const author = await Author.findByPk(id);
  if (!author) {
    return res.status(404).json({ error: 'Autor no encontrado' });
  }

  return res.json(author);
});

router.patch('/:id', authenticate, async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    return res.status(400).json({ error: 'id inválido' });
  }

  const name = req.body && req.body.name;
  if (typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ error: 'name es requerido' });
  }

  const author = await Author.findByPk(id);
  if (!author) {
    return res.status(404).json({ error: 'Autor no encontrado' });
  }

  await author.update({ name: name.trim() });
  return res.json(author);
});

router.delete('/:id', authenticate, async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) {
    return res.status(400).json({ error: 'id inválido' });
  }

  const author = await Author.findByPk(id);
  if (!author) {
    return res.status(404).json({ error: 'Autor no encontrado' });
  }

  await author.destroy();
  return res.status(204).end();
});

module.exports = router;
