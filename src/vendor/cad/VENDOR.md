# Vendor: cad (lector de DXF y de DWG)

El lector de DXF y de DWG de **Concreta FEM** (proyecto propio), copiado tal cual.
Lee un DXF ASCII o un DWG de R14 a 2018 y da el mismo `Dxf`: versión, `$INSUNITS`,
capas, bloques y las entidades del espacio modelo, cada una con sus pares (código de
grupo, valor) sin interpretar. `aplanarDxf` saca de ahí la geometría y los textos.

- **Origen:** `Concreta FEM`, `src/dxf/` y `src/dwg/` (último commit que los toca:
  `167e15b30a2352a80d2c61096d1fd791f231dc42`, 2026-11-05; copiado el 2026-11-27).
- **Qué se copió:** `dxf/lector.ts`, `dxf/aplanar.ts` y de `dwg/`: `bits`, `cabecera`,
  `entidades`, `lector`, `objetos`, `secciones2004`, `secciones2007` y `version`.
  No se copiaron las pruebas ni `comparar.ts`: sus oráculos (ezdxf y las muestras de
  AutoCAD de ACadSharp) viven en Concreta FEM.
- **Licencia:** el código de `dwg/` está portado de
  [ACadSharp](https://github.com/DomCR/ACadSharp) (MIT, commit
  `d9f3de8c9910b602d392aa1acc72b62c095ec40e`). Ver `LICENSE-ACadSharp` en esta carpeta.
  Qué fichero sale de cuál está en el `NOTICE` de Concreta FEM.
- **Dependencias de runtime:** ninguna.

## Política

- Lo que se arregle aquí se lleva también a Concreta FEM, que es donde están los
  oráculos. Si allí cambia el lector, se vuelve a copiar y se anota el commit.
- ESLint no audita esta carpeta; `tsc` sí la compila con el strict del proyecto.
- Lo que Mediciones necesita por encima (bloques expandidos, hojas, recintos,
  consultas) va fuera, en `src/core/cadDibujo.ts` y `src/core/cadMedir.ts`.

## Divergencias respecto al origen

- `dwg/entidades.ts`: el `HATCH` se traduce con sus contornos (`sombreado`, portado de
  `readHatch` de ACadSharp, el mismo commit), hasta el estilo (75 y 76); el patrón y las
  semillas no se leen. Hecho aquí el 2026-11-29: falta llevarlo a Concreta FEM y probarlo
  con sus oráculos. `aplanar.ts` sigue sin dibujarlos; los mide `core/cadSombreado`.

## Lo que el lector no lee (y `cadDibujo` avisa)

- El espacio papel.
- El patrón y las semillas de los sombreados (`HATCH`) en DWG; sus contornos sí.
- Los datos extendidos: un bloque dinámico sale con su nombre anónimo (`*U12`).
- Las referencias externas: el bloque falta. `cadDibujo.fundirXrefs` las carga del
  fichero de al lado.
