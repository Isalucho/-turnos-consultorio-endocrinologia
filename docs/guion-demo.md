# Guion de la demo para la Dra. (unos 10 minutos)

Idea central: **los pacientes sacan turno solos desde el celular, sin crear cuenta ni recordar contraseñas, y la
secretaria ve todo ordenado en el panel.**

La prueba automática `tests/e2e/demo.spec.ts` recorre este mismo guion y guarda una captura de cada paso en
`docs/ensayo/` (`npm run test:demo`). Si el sistema cambia y un paso deja de funcionar como dice acá, esa prueba falla.

## Antes de la demo (10 minutos antes)

1. Tener abierto en la PC `dragracieladip.com.ar` y en otra pestaña `dragracieladip.com.ar/login` con la sesión del
   panel iniciada.
2. Tener el celular a mano con la página principal abierta (para el paso 2).
3. Elegir un día **lejano** para la reserva de muestra y anotar que hay que cancelarla al final (paso 6).

## Paso 1 — La página principal (1 min)

- Mostrar el título "Sacá tu turno online", la dirección y los **dos teléfonos** (en el celular, tocarlos llama).
- **Decir:** "Esto es lo primero que ve el paciente. No tiene que registrarse."

## Paso 2 — Un paciente saca turno desde el celular (3 min)

1. Tocar **Sacar turno**, elegir el día y un horario.
2. Completar nombre, DNI, celular y obra social (mostrar que está **Subsidio de Salud**). Dejar el email vacío.
3. Marcar la política de privacidad y **Confirmar turno**.
- **Decir:** "Con el DNI ya lo reconocemos la próxima vez. Si deja el email, le llega la confirmación con un botón
  para cancelar; si no, en pantalla le quedan los teléfonos del consultorio."

## Paso 3 — Si se equivoca (1 min)

- Volver a sacar turno escribiendo el DNI con letras: aparece el aviso y **no se borra lo que escribió**.

## Paso 4 — La secretaria lo ve en el panel (2 min)

1. En la PC, panel → **Turnos**, filtrar por el día elegido: aparece el paciente con DNI, obra social y teléfono.
2. Mostrar **Marcar pagado** (efectivo o transferencia) y **Marcar realizado**.
- **Decir:** "Acá ven todos los turnos del día y quién pagó."

## Paso 5 — Bloquear un día (1 min)

- Panel → **Bloqueos**: bloquear una franja del día elegido y mostrar en la web que esos horarios desaparecen.

## Paso 6 — Cerrar (1 min)

- **Cancelar** la reserva de muestra desde el panel y quitar el bloqueo, para no dejar datos de prueba.
- Preguntas abiertas para la Dra.: ¿le alcanza el límite de 2 turnos pendientes por DNI? ¿quiere avisos por WhatsApp
  en el futuro?

## Lo que NO hay que prometer

- Avisos por WhatsApp o SMS (hoy solo hay email).
- Que el paciente pueda reprogramar solo (hoy cancela y saca otro).
- Recordatorios automáticos el día anterior.
