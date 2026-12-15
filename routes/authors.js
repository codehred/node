'use strict';

const express = require('express');
const { Author } = require('../models');
const authenticate = require('../middleware/authenticate');
const { parseId, normalizeSingleLine } = require('../utils/validation');

const router = express.Router();
const MAX_AUTHOR_NAME_LENGTH = 120;

function validateAuthorName(body) {
  const rawName = body && typeof body === 'object' && !Array.isArray(body) ? body.name : undefined;
  const name = normalizeSingleLine(rawName);
  if (!name) {
    return { error: 'name es requerido' };
  }
  if (name.length > MAX_AUTHOR_NAME_LENGTH) {
    return { error: `name no puede exceder ${MAX_AUTHOR_NAME_LENGTH} caracteres` };
  }
  return { name };
}

router.post('/', authenticate, async (req, res, next) => {
  try {
    const { name, error } = validateAuthorName(req.body);
    if (error) {
      return res.status(400).json({ error });
    }

    const author = await Author.create({ name });
    return res.status(201).json(author);
  } catch (error) {
    return next(error);
  }
});

router.get('/', async (req, res, next) => {
  try {
    const authors = await Author.findAll({ order: [['id', 'ASC']] });
    return res.json(authors);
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

    const author = await Author.findByPk(id);
    if (!author) {
      return res.status(404).json({ error: 'Autor no encontrado' });
    }

    return res.json(author);
  } catch (error) {
    return next(error);
  }
});

async function updateAuthorHandler(req, res, next) {
  try {
    const id = parseId(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'id inválido' });
    }

    const { name, error } = validateAuthorName(req.body);
    if (error) {
      return res.status(400).json({ error });
    }

    const author = await Author.findByPk(id);
    if (!author) {
      return res.status(404).json({ error: 'Autor no encontrado' });
    }

    await author.update({ name });
    return res.json(author);
  } catch (error) {
    return next(error);
  }
}

router.patch('/:id', authenticate, updateAuthorHandler);
router.put('/:id', authenticate, updateAuthorHandler);

router.delete('/:id', authenticate, async (req, res, next) => {
  try {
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
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
