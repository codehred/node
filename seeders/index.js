// index.js
const express = require('express');
const posts = require('./posts');

// Inicializar la aplicación Express
const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

// Ruta base
app.get('/', (req, res) => {
  res.json({ message: 'Bienvenido a la API de Blog Posts' });
});

// GET - Obtener todos los posts
app.get('/api/posts', (req, res) => {
  res.json(posts);
});

// POST - Crear un nuevo post
app.post('/api/posts', (req, res) => {
  const { title, content, author } = req.body;
  
  if (!title || !content || !author) {
    return res.status(400).json({ error: 'Todos los campos son requeridos' });
  }

  const newPost = {
    id: Math.max(0, ...posts.map(post => post.id)) + 1,
    title,
    content,
    author,
    date: new Date()
  };

  posts.push(newPost);
  res.status(201).json(newPost);
});

// DELETE - Eliminar un post por id enviado en el body
app.delete('/api/posts', (req, res) => {
  const postIndex = posts.findIndex(post => post.id === Number(req.body.id));

  if (postIndex === -1) {
    return res.status(404).end();
  }

  posts.splice(postIndex, 1);
  return res.status(204).end();
});

// Iniciar el servidor
app.listen(PORT, () => {
  console.log(`Servidor corriendo en http://localhost:${PORT}`);
});