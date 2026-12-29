# Kiko’s Letras · Kokolabs

Juego de palabras para una persona contra Kiko o para grupos de 2 a 16 personas. Cada participante usa su celular y el grupo puede compartir una pantalla.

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
4. El anfitrión elige **Clásico**, **Eliminación**, **Cadena de palabras** o **Reto semanal**. En los tres primeros modos elige de 1 a 10 rondas y 10, 15, 20 o 30 segundos por turno. Elige una o varias bibliotecas. Pulsa **Ver temas** para consultar los 20 temas de cada una. Por defecto se usa el modo Clásico con las ocho bibliotecas, cinco rondas y 10 segundos por turno.
5. Abre **Reglas** para elegir los equipos y las reglas opcionales. Al crear la sala, todas están desactivadas. Pulsa **Iniciar partida** cuando estén todos.

## Libro del grupo

Cada persona puede guardar, editar o retirar un tema secreto de hasta 48 caracteres en **Libro del grupo**. Los demás ven el número de temas distintos y descubren cada uno cuando sale sorteado. En **Bibliotecas**, el anfitrión elige **Solo bibliotecas**, **Mezclar temas** o **Solo el grupo**. Para jugar solo con los aportes se necesita un tema distinto por ronda. La revancha conserva los aportes y permite editarlos.

Los temas del grupo se anuncian con la voz en español del navegador cuando está disponible. Si se agota el libro en un desempate, se vuelve a sortear entre sus temas, evitando el último cuando hay más de uno.

## Jugar

Kiko abre el libro y anuncia el tema sorteado al iniciar cada ronda. Los temas no se repiten en las rondas regulares. La presentación dura cinco segundos y después comienza el reloj del primer jugador. La voz se activa por defecto en el dispositivo del anfitrión. Para escucharla en el televisor, pulsa **Activar voz** en la pantalla del grupo y silencia el celular del anfitrión con **Voz activa**.

Di una palabra en voz alta y toca su inicial. Por ejemplo, si el tema es «Animales» y dices «gato», toca la G. El grupo comprueba las respuestas de viva voz. Cada letra queda bloqueada hasta la siguiente ronda. La ruleta tiene las 27 letras del español, incluida la Ñ.

- **Clásico**. Los turnos se repiten con el mismo tema. Cada letra tocada suma un punto. Si pasas o se acaba el tiempo, sigue otra persona. La ronda termina cuando se agotan las letras, cuando todos pasan o se quedan sin tiempo en turnos consecutivos o cuando queda una sola persona conectada.
- **Duelo contra Kiko**. Pulsa el botón de la portada o elige el modo en una sala donde estés a solas. Elige las bibliotecas, el número de rondas, tu tiempo por turno y la dificultad. Tú y Kiko alternan turnos como en Clásico. Kiko muestra su palabra y marca la inicial. Con la voz activa y una voz en español disponible, también la dice. En Fácil puede pasar, en Normal elige al azar y en Difícil busca las iniciales más comunes. Si se queda sin respuestas disponibles, pasa.
- **Escalera de Kiko**. Elige este modo en una sala individual. Cada escalón es un duelo con el marcador a cero. Tienes 20, 15, 12, 10 y 8 segundos por turno, respectivamente. Kiko empieza en Fácil, pasa a Normal en el tercer escalón y a Difícil en los dos últimos. Para subir debes ganar el duelo. Si empatas o pierdes, pulsa **Reintentar escalón**. La sala conserva los escalones superados hasta completar los cinco. Después puedes empezar desde el primero.
- **Eliminación**. Los turnos se repiten con el mismo tema. Si pasas o se acaba el tiempo, quedas fuera de esa ronda. La última persona en juego suma un punto. Si se usan las 27 letras, cada participante que siga en juego suma un punto.
- **Cadena de palabras**. La primera palabra empieza con cualquier letra. Di tu palabra y toca su última letra. Esa letra se destaca como inicial obligatoria para la siguiente persona. Por ejemplo, «gato» → O, «oso» → O, «oveja» → A. Puedes repetir letras. Cada respuesta suma un punto. Pasar conserva la inicial y una revisión que rechaza la jugada restaura la anterior.
- **Reto semanal**. Cada lunes a las 00:00 UTC cambian los cinco temas. Cada participante tiene un turno de diez segundos por tema, sin reglas opcionales. Al terminar, pulsa **Compartir tarjeta** para ver los temas y los puntos acumulados por el grupo. Puedes guardar la imagen PNG o usar la función de compartir del dispositivo.

El anfitrión inicia la siguiente ronda y todos vuelven a jugar. El primer turno rota entre los participantes. Gana quien tenga más puntos al terminar. **Revancha** vuelve a la sala con los mismos ajustes y los puntajes a cero.

## Reglas opcionales

- **Libro de los retos**. En **Reglas**, activa esta opción para añadir una condición al tema de cada ronda. Por ejemplo, para «Animales» y «Dos sílabas» puedes decir «gato» y marcar la G. Toca la condición en el centro de la ruleta para consultar el ejemplo mientras corre el reloj. El grupo valida las palabras de viva voz. Kiko selecciona respuestas que cumplen la condición y evita el ejemplo. Los temas del grupo reciben una condición sin ejemplo. La regla está disponible en los modos regulares, el duelo y la escalera.
- **Robo de turno**. En Clásico, si el reloj llega a cero, los demás jugadores tienen tres segundos para tocar **¡Yo sé!**. En equipos solo pueden reclamar los rivales. El primero que llega obtiene un turno extra con el tiempo completo. Si elige una letra, suma los puntos habituales. Después sigue el orden normal, incluso si le toca de nuevo a quien ganó el robo. Pasar voluntariamente o agotar un turno extra no abre otro robo.
- **Letra libre**. En Clásico y Eliminación, el anfitrión puede recuperar una letra usada por ronda. El reloj sigue corriendo y se mantienen los puntos de las jugadas anteriores.
- **Pistas de Kiko**. El libro muestra un ejemplo para cada uno de los 160 temas de las bibliotecas. El grupo reserva esa palabra durante la ronda y puede seguir usando su inicial. Si el navegador admite voces en español, también se lee el ejemplo. Los aportes del grupo se presentan sin ejemplo.
- **Por equipos**. La sala reparte a los jugadores entre Rojo y Azul. Los equipos se alternan y cada uno rota a sus integrantes. En Clásico se suman las letras de cada equipo. En Eliminación, el último equipo en juego gana un punto. Si se acaban las letras, cada equipo que siga en juego suma un punto. El desempate se juega entre los dos equipos.
- **Comodín de rescate**. En Eliminación, la primera vez que se acaba tu tiempo, el comodín se usa automáticamente. Cedes el turno y sigues en juego. Pasar o recibir un rechazo te elimina de la ronda. El comodín se recupera en la revancha.
- **Letras difíciles**. En Clásico, Kiko destaca tres letras doradas en cada ronda. Cada una vale dos puntos. Si se rechaza la jugada, se retiran ambos puntos.
- **¿Vale esa palabra?** El anfitrión puede revisar la última letra jugada antes de que se registre otro turno o se avance de ronda. La partida se pausa y todos ven el tema, el jugador y la inicial. Tras escuchar al grupo, el anfitrión pulsa **Sí, vale** o **Rechazar**. Si la rechaza, la letra vuelve a estar disponible. En Clásico se retira el punto y en Eliminación la persona queda fuera de esa ronda. Si la partida continúa, el reloj recupera el tiempo restante.
- **Desempate relámpago**. Si varias personas empatan en el primer lugar, el anfitrión pulsa **Iniciar desempate**. Solo juegan los líderes, con un tema nuevo y cinco segundos por turno. Se aplican las reglas de Eliminación. Si se agotan las letras y sigue el empate, se juega otro desempate.

## Reconexión y pruebas

Recarga la misma pestaña para recuperar tu lugar. El reloj sigue corriendo durante una desconexión. Tras 10 segundos sin conexión se cede el turno pendiente y, si corresponde, se transfiere el rol de anfitrión. Salir de la sala aplica estos cambios de inmediato.

Las salas caducan tras seis horas sin actividad. En local se guardan en memoria y se pierden al reiniciar el servidor.

Ejecuta `npm test` para comprobar los turnos, la selección de bibliotecas, el sorteo, las letras utilizadas, la pantalla compartida, el reloj, la reconexión y la revancha.
