#!/usr/bin/env python3
"""Pasa face_landmarks_detector.tflite (dentro de face_landmarker.task, Apache-2.0) a cara.bin para `cara.blood`.

    uv run --with tflite --with numpy exportar_cara.py face_landmarks_detector.tflite cara.bin

Los pesos van en float16, igual que en el original, en el orden en que la red los usa.
Conv: [salida][fila del kernel][columna][entrada]; por canal: [canal][fila][columna].
"""
import struct, sys
import numpy as np, tflite

b = open(sys.argv[1], 'rb').read()
m = tflite.Model.GetRootAsModel(b, 0)
g = m.Subgraphs(0)
B = tflite.BuiltinOperator


def tipo(o):
    c = m.OperatorCodes(o.OpcodeIndex())
    return max(c.BuiltinCode(), c.DeprecatedBuiltinCode())


def opciones(o, clase):
    x = clase()
    t = o.BuiltinOptions()
    x.Init(t.Bytes, t.Pos)
    return x


origen = {}  # tensor float32 -> tensor float16 del que sale
sal, forma = [], []


def pesos(i):
    t = g.Tensors(origen[i])
    assert t.Type() == tflite.TensorType.FLOAT16
    return np.frombuffer(m.Buffers(t.Buffer()).DataAsNumpy().tobytes(), '<f2').reshape(t.ShapeAsNumpy())


for k in range(g.OperatorsLength()):
    o = g.Operators(k)
    e, t = o.InputsAsNumpy(), tipo(o)
    if t == B.DEQUANTIZE:
        origen[o.Outputs(0)] = e[0]
    elif t == B.CONV_2D:
        q = opciones(o, tflite.Conv2DOptions)
        assert q.FusedActivationFunction() == 0 and q.DilationHFactor() == 1
        w = pesos(e[1])
        forma.append(('conv', w.shape, q.StrideH(), 'SAME' if q.Padding() == 0 else 'VALID'))
        # De las dos salidas de un solo numero, la presencia de cara es Identity_1.
        if w.shape[0] == 1 and g.Tensors(o.Outputs(0)).Name() != b'Identity_1':
            continue
        sal += [w, pesos(e[2])]
    elif t == B.DEPTHWISE_CONV_2D:
        q = opciones(o, tflite.DepthwiseConv2DOptions)
        assert q.FusedActivationFunction() == 0 and q.StrideH() == 1 and q.Padding() == 0
        sal += [pesos(e[1])[0].transpose(2, 0, 1), pesos(e[2])]
    elif t == B.PRELU:
        sal.append(pesos(e[1]))
    elif t == B.MAX_POOL_2D:
        q = opciones(o, tflite.Pool2DOptions)
        assert (q.StrideH(), q.FilterHeight()) == (2, 2)
    elif t == B.PAD:
        n = np.frombuffer(m.Buffers(g.Tensors(e[1]).Buffer()).DataAsNumpy().tobytes(), '<i4').reshape(4, 2)
        assert n[:3].sum() == 0 and n[3, 0] == 0  # canales en cero, al final
v = np.concatenate([x.ravel() for x in sal])
open(sys.argv[2], 'wb').write(b'CARA' + struct.pack('<II', 1, v.size) + v.tobytes())
print(v.size, 'pesos;', [f for f in forma if f[1][1] != 1])
