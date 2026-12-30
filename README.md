# Movimientos oculares

App web para grabar y analizar movimientos oculares con el celular: https://debaq.github.io/ojo-web/

Todo corre en el equipo. El video no se sube a ninguna parte.

## Pruebas

- **Espontáneo**, mirando un punto y sin punto.
- **Posiciones de la mirada**: centro, derecha, izquierda, arriba y abajo.
- **Optocinético**: barras a ambos lados, fase lenta, ganancia y asimetría.
- **Pendular**: seguimiento de un punto a 0,2 y 0,4 Hz, con ganancia.
- **Sacadas**: amplitud alcanzada.

También analiza videos ya grabados donde se vea toda la cara (MP4 o MOV de preferencia). Entrega dirección, frecuencia y velocidad de fase lenta, el trazado de ambos ojos y los datos en CSV.

Los grados son aproximados: se calculan con el tamaño del iris, sin calibración. A 30 cuadros por segundo detecta nistagmos de hasta unos 3 Hz.

## Cómo está hecho

La red que ubica la cara y el iris (478 puntos, pesos de MediaPipe FaceLandmarker) está escrita en [Blood](https://github.com/anomalyco/blood) y compilada a WebAssembly: `cara.blood` y `red.blood`. El resto es JavaScript sin dependencias, en `web/`:

- `pruebas.js` y `grabar.js`: estímulos y grabación.
- `mp4.js`: lectura del video cuadro a cuadro.
- `cara.js` y `fino.js`: posición del ojo. La red sirve de guía y la medida horizontal sale del borde del iris y del registro de la piel que lo rodea.
- `nistagmo.js`: latidos y fase lenta.

El modo para videos de máscara usa otros pesos, que no se incluyen.

```sh
scripts/construir.sh   # compila web/cara.wasm (Clang 22)
scripts/servir.sh      # http://localhost:8790
```

## Licencia

Uso no comercial. Ver [LICENSE.md](LICENSE.md).
