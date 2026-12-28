'use strict'

const libraries = {
  'Vida diaria': [
    'Nombres de personas', 'Comidas', 'Cosas de la cocina', 'Profesiones',
    'Prendas de vestir', 'Cosas de la escuela', 'Bebidas', 'Cosas de la casa',
    'Partes del cuerpo', 'Cosas de una fiesta', 'Dulces y postres', 'Cosas que ves en la calle',
    'Cosas que hay en una mochila', 'Herramientas', 'Cosas del baño', 'Tareas de la casa',
    'Objetos de oficina', 'Calzado', 'Cosas que compras en el súper', 'Cosas que usas al despertar'
  ],
  Naturaleza: [
    'Animales', 'Frutas y verduras', 'Plantas y flores', 'Animales del mar',
    'Animales que vuelan', 'Cosas que ves en el cielo', 'Árboles', 'Animales de granja',
    'Cosas que hay en un bosque', 'Insectos', 'Animales que viven en la selva', 'Cosas que da la naturaleza',
    'Animales con manchas', 'Animales que saltan', 'Animales que ponen huevos', 'Animales con cola',
    'Animales del desierto', 'Cosas que crecen en un jardín', 'Animales que nadan', 'Animales que viven de noche'
  ],
  Entretenimiento: [
    'Deportes', 'Juguetes', 'Personajes de ficción', 'Películas',
    'Instrumentos musicales', 'Canciones', 'Juegos de mesa', 'Videojuegos',
    'Cantantes y bandas', 'Series de televisión', 'Libros', 'Actores y actrices',
    'Superhéroes', 'Personajes de dibujos animados', 'Villanos', 'Juegos de patio',
    'Equipos deportivos', 'Bailes', 'Deportistas', 'Cosas que ves en un concierto'
  ],
  Viajes: [
    'Ciudades', 'Países', 'Medios de transporte', 'Cosas de la playa',
    'Cosas que llevas en la maleta', 'Cosas de un hotel', 'Lugares para visitar', 'Comidas típicas',
    'Idiomas', 'Cosas de un aeropuerto', 'Recuerdos de viaje', 'Cosas para acampar',
    'Cosas que ves desde un tren', 'Lugares de una ciudad', 'Cosas de un parque', 'Destinos de vacaciones',
    'Cosas que haces en un viaje', 'Lugares para tomar fotos', 'Cosas que ves en una carretera', 'Cosas de un paseo en barco'
  ],
  Imaginación: [
    'Poderes de superhéroes', 'Seres mágicos', 'Cosas que hacen ruido', 'Cosas que dan miedo',
    'Nombres para un robot', 'Cosas que brillan', 'Cosas que podrían volar', 'Nombres para un planeta',
    'Cosas que caben en un bolsillo', 'Cosas que harían reír a un dragón', 'Regalos para un gigante', 'Cosas que llevarías a la Luna',
    'Cosas que pedirías a un genio', 'Nombres para una mascota', 'Objetos mágicos', 'Cosas de un castillo',
    'Cosas que perdería un pirata', 'Nombres para un superhéroe', 'Cosas que harías si fueras invisible', 'Cosas que escondería un duende'
  ],
  'Sabores': [
    'Frutas', 'Verduras', 'Ingredientes de una pizza', 'Sabores de helado',
    'Cosas que comes en el desayuno', 'Comidas que se comen con la mano', 'Ingredientes de una ensalada', 'Cosas dulces',
    'Comidas que se sirven calientes', 'Cosas que llevas a un picnic', 'Comidas que hacen ruido al morderlas', 'Cosas que se pueden untar',
    'Comidas que llevan queso', 'Ingredientes de una sopa', 'Comidas de cumpleaños', 'Cosas que se hornean',
    'Comidas que se comen frías', 'Cosas que hay en una nevera', 'Comidas para llevar', 'Cosas que puedes poner en un sándwich'
  ],
  'Adivina cómo es': [
    'Cosas redondas', 'Cosas que huelen bien', 'Cosas suaves', 'Cosas que pesan mucho',
    'Cosas que se rompen fácilmente', 'Cosas que se estiran', 'Cosas que flotan', 'Cosas que tienen ruedas',
    'Cosas que se pueden doblar', 'Cosas que tienen botones', 'Cosas que se derriten', 'Cosas con rayas',
    'Cosas que tienen agujeros', 'Cosas que se abren y se cierran', 'Cosas que se pueden apilar', 'Cosas que se pegan',
    'Cosas que caben en la mano', 'Cosas que se inflan', 'Cosas que dan sombra', 'Cosas que tienen patas'
  ],
  'Entre amigos': [
    'Planes para el fin de semana', 'Cosas que puedes regalar', 'Cosas para una fiesta de disfraces', 'Motivos para celebrar',
    'Cosas que te hacen reír', 'Cosas que se pueden compartir', 'Cosas que haces con amigos', 'Cosas que haces cuando llueve',
    'Cosas que llevas a una pijamada', 'Cosas que haces en vacaciones', 'Cosas que te relajan', 'Cosas que harías en un día libre',
    'Cosas que puedes coleccionar', 'Cosas que te gustaría aprender', 'Cosas que puedes hacer con papel', 'Cosas para un día de campo',
    'Cosas que puedes dibujar', 'Cosas que haces en familia', 'Cosas que harías en un parque', 'Cosas que se pueden intercambiar'
  ]
}

if (typeof module !== 'undefined') module.exports = libraries
