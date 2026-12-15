'use strict';

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, 'seeders/.env') });

const express = require('express');
const passport = require('./config/passport');
const authRoutes = require('./routes/auth');
const authorRoutes = require('./routes/authors');
const postRoutes = require('./routes/posts');

const app = express();
const port = process.env.PORT || 3001;

app.use(express.json());
app.use(passport.initialize());
app.get('/', (req, res) => {
  res.json({ message: 'Bienvenido a la API de Hybridge Blog' });
});
app.use('/api/auth', authRoutes);
app.use('/api/authors', authorRoutes);
app.use('/api/posts', postRoutes);

app.use((error, req, res, next) => {
  console.error(error);
  if (res.headersSent) {
    return next(error);
  }

  const status = error.status === 400 ? 400 : 500;
  return res.status(status).json({
    error: status === 400 ? 'JSON inválido' : 'Error interno del servidor'
  });
});

app.listen(port, () => {
  console.log(`Hybridge Blog API escuchando en http://localhost:${port}`);
});
