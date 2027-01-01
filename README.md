# Movimientos oculares

App web para grabar y analizar movimientos oculares con el celular: https://debaq.github.io/ojo-web/

Todo corre en el equipo. El video no se sube a ninguna parte.

## Pruebas

- **Espontáneo**, mirando un punto y sin punto.
- **Posiciones de la mirada**: centro, derecha, izquierda, arriba y abajo.
- **Optocinético**: barras a ambos lados, fase lenta, ganancia y asimetría.
- **Pendular**: seguimiento de un punto a 0,2 y 0,4 Hz, con ganancia.
- **Sacadas**: amplitud alcanzada.

También analiza videos ya grabados (MP4 o MOV de preferencia): con toda la cara a la vista, o con los ojos de cerca (con o sin lentes de Frenzel o de +20, en prueba). El modo se elige solo y se puede cambiar bajo el video. Entrega dirección, frecuencia y velocidad de fase lenta, el trazado de ambos ojos y los datos en CSV.

Al reproducir muestra los dos ojos ampliados, con un contador de latidos. Después, la fase lenta en el tiempo, el latido típico y, en las posiciones de la mirada, un mapa con flechas. Con los videos de las cuatro irrigaciones arma la mariposa calórica y calcula paresia y preponderancia (Jongkees). Todo se puede guardar en un informe PDF de una página.

Sin calibrar, los grados son aproximados: se calculan con un iris promedio. Con la hoja impresa (`web/hoja-calibracion.pdf`) se ajustan a cada paciente y se informa el error. A 30 cuadros por segundo detecta nistagmos de hasta unos 3 Hz.

## Antes de grabar

- **Semáforo**: con la cámara abierta avisa si falta luz, si los ojos salen chicos o borrosos, si se mueve el celular o la cabeza y cuántos cuadros por segundo llegan de verdad.
- **Mi cámara**: 12 segundos mirando un punto. A esa grabación se le suman nistagmos simulados y se muestra cuáles encuentra la app con ese celular y esa luz.

Al grabar también se lee el sensor de movimiento del celular. Los tramos con sacudidas no se miden y quedan marcados en el trazado; si los ojos llevan el mismo ritmo que el celular, la app avisa que puede ser su temblor y no un nistagmo. El iPhone pide permiso para usarlo; sin él, todo lo demás funciona igual.

## Cómo está hecho

La red que ubica la cara y el iris (478 puntos, pesos de MediaPipe FaceLandmarker) está escrita en [Blood](https://github.com/anomalyco/blood) y compilada a WebAssembly: `cara.blood` y `red.blood`. El resto es JavaScript sin dependencias, en `web/`:

- `pruebas.js` y `grabar.js`: estímulos y grabación.
- `condiciones.js` y `camara.js`: el semáforo y la prueba de la cámara.
- `celular.js`: sensor de movimiento, sacudidas y comparación de ritmos.
- `mp4.js`: lectura del video cuadro a cuadro.
- `cara.js` y `fino.js`: posición del ojo. La red sirve de guía y la medida horizontal sale del borde del iris y del registro de la piel que lo rodea.
- `nistagmo.js`: latidos y fase lenta.
- `medidas.js`: contador, culminación, latido típico y Jongkees.
- `dibujos.js` e `informe.js`: gráficos y PDF.

Los ojos de cerca usan otras dos redes: una ubica el ojo (`web/modelo.bin`) y otra da el centro de la pupila (`web/pupila.bin`). Van compiladas en `web/ojo.wasm`.

```sh
scripts/construir.sh   # compila web/cara.wasm (Clang 22)
scripts/servir.sh      # http://localhost:8790
scripts/publicar.sh    # publica web/ en GitHub Pages
```

## Licencia

Uso no comercial. Ver [LICENSE.md](LICENSE.md).
