# Kiko’s Letras · Kokolabs

Juego presencial de palabras para 2 a 16 personas. Cada participante usa su celular y el grupo puede compartir una pantalla.

## Iniciar el servidor

Desde la carpeta `letras`, con Node.js 24 y npm, ejecuta:

```sh
npm ci
npm start
```

Abre [localhost:3016](http://localhost:3016). Para cambiar el puerto, usa `PORT=3017 npm start`. Conecta los celulares a la misma red local. Si el servidor tiene varias interfaces de red, abre el juego en la computadora con la dirección IP que usan los celulares. Para un servidor público, define `PUBLIC_URL` con el origen del sitio.

## Jugar en línea e instalar

Abre [Kiko’s Letras en Netlify](https://kikos-letras.netlify.app/). La aplicación se puede instalar desde Chrome o añadir a la pantalla de inicio desde el menú Compartir de Safari. La portada está disponible sin conexión después de la primera visita. Las partidas requieren conexión.

El servidor local usa Socket.IO. En Netlify, las salas se sincronizan por HTTPS con Netlify Functions y Netlify Blobs. Ejecuta `npm run build` para preparar la versión web en `dist`.

## Crear una sala

1. Escribe tu nombre, elige uno de los 36 avatares y pulsa **Crear sala**. El anfitrión también juega.
2. Comparte el QR, el enlace o el código de seis dígitos. Para probar en una computadora, abre el enlace de invitación en una ventana privada.
3. Pulsa **Abrir pantalla del grupo** para mostrar la partida en otra pestaña. Puedes llevarla a un televisor o proyector. Esta pantalla muestra el QR, la ruleta, el reloj y el marcador sin ocupar un lugar de jugador.
4. Elige entre 1 y 10 rondas y 10, 15, 20 o 30 segundos por turno. Elige una o varias bibliotecas. Pulsa **Ver temas** para consultar los 20 temas de cada una. Por defecto se usan las ocho bibliotecas, con cinco rondas de 10 segundos por turno.
5. Pulsa **Iniciar partida** cuando estén todos.

## Jugar

En cada ronda se sortea un tema de las bibliotecas elegidas. En el centro de la ruleta se muestran la biblioteca, el tema y el reloj. Los temas no se repiten durante la partida. Cada persona tiene un turno por ronda y el primer turno rota entre los participantes.

Di una palabra en voz alta y toca su inicial. Por ejemplo, si el tema es «Animales» y dices «gato», toca la G. El grupo comprueba las respuestas de viva voz. Cada letra tocada suma un punto y queda bloqueada hasta la siguiente ronda. La ruleta tiene las 27 letras del español, incluida la Ñ.

Si pulsas **Pasar** o se acaba el tiempo, sigue otra persona y no sumas puntos. El anfitrión inicia la siguiente ronda. Al terminar gana quien tenga más puntos. Si hay empate en el primer puesto, se muestra el empate. **Revancha** vuelve a la sala con los mismos ajustes y los puntajes a cero.

## Reconexión y pruebas

Recarga la misma pestaña para recuperar tu lugar. El reloj sigue corriendo durante una desconexión. Tras 10 segundos sin conexión se cede el turno pendiente y, si corresponde, se transfiere el rol de anfitrión. Salir de la sala aplica estos cambios de inmediato.

Las salas caducan tras seis horas sin actividad. En local se guardan en memoria y se pierden al reiniciar el servidor.

Ejecuta `npm test` para comprobar los turnos, la selección de bibliotecas, el sorteo, las letras utilizadas, la pantalla compartida, el reloj, la reconexión y la revancha.
