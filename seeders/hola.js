console.log("Hola"); 
//hola

// basicos.js

// Función para sumar
function suma(a, b) {
  return a + b;
}

// Función para restar
function resta(a, b) {
  return a - b;
}

// Exportamos las funciones para que puedan ser usadas desde otros archivos
module.exports = { suma, resta };


// app.js

// Importamos el módulo personalizado que creamos
const operaciones = require('./basicos');

// Ahora podemos usar las funciones definidas en matematicas.js
console.log('La suma es:', operaciones.suma(5, 3));
console.log('La resta es:', operaciones.resta(5, 3));