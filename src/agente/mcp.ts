/* ===========================================================================
   agente/mcp — el servidor MCP de Concreta Mediciones (stdio).
   ---------------------------------------------------------------------------
   (docs/plan-agente-carpeta.md D5, F2)

   Publica las órdenes de `agente/ordenes` como herramientas, tal cual: misma
   entrada, misma salida (JSON en texto; `isError` cuando `ok` es false; si la
   orden da una imagen, va detrás como imagen). La guía
   va en las instrucciones de `initialize`, en el recurso `mediciones://guia` y en
   la herramienta `guia`, porque no todos los clientes leen las instrucciones.

   Con el SDK oficial (MIT), empaquetado dentro del `.mjs`: lo instalan usuarios
   con versiones de cliente que no controlamos, y el SDK sigue al protocolo.
   =========================================================================== */
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import {
  NOMBRE_MCP,
  ORDENES,
  URL_APP,
  autorDeEstaSesion,
  ejecutar,
  sinImagen,
  textoGuia,
} from './ordenes';

const RECURSO_GUIA = 'mediciones://guia';

const PREAMBULO = `Concreta Mediciones por MCP: el presupuesto de una obra (capítulos, partidas, mediciones, precios y certificaciones) en un fichero <obra>.mediciones.json de su carpeta, que el técnico tiene abierto en la app (${URL_APP}). Las rutas, absolutas. Lee la obra con obra, resumen, arbol y partida; lo que el técnico tiene abierto («esta partida»), con seleccion; cámbiala solo con editar; comprueba con validar. Los precios salen del técnico o de una base de precios en el disco (.bc3): búscalos con buscar_base y cópialos con copiar_de_base. Si los planos están en DWG o DXF, las cantidades salen de ellos: míralos con planos, plano_inventario, plano_textos y medir, y escríbelas con la operación medir_en_plano de editar (el plano y la consulta: la cantidad la pone la herramienta). Las zonas con nombre de un plano («Vivienda A») se marcan con la operación zona y se nombran en las consultas; desglose: "zona" reparte una medida por ellas. Lo que coge una medida se ve con plano_vista (una imagen del plano con ello marcado). Las medidas guardadas se repiten con remedir. En una obra entera se trabaja con plan de medición (plan_medicion): propón sus filas con plan_fila, el técnico las aprueba en la app, se miden con medir_fila y se comprueban por otro método con comprobar. Lo que cada bloque y cada capa fue en obras anteriores está en el diccionario de la oficina (diccionario). Los precios y las mediciones no se inventan.

`;

/** El servidor, sin transporte (las pruebas lo conectan en memoria). */
export function crearServidor(version: string): Server {
  const servidor = new Server(
    { name: NOMBRE_MCP, title: 'Concreta Mediciones', version },
    { capabilities: { tools: {}, resources: {} }, instructions: PREAMBULO + textoGuia() },
  );

  servidor.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: ORDENES.map((o) => ({
      name: o.nombre,
      description: o.descripcion,
      inputSchema: o.entrada as { type: 'object' },
      annotations: { readOnlyHint: o.soloLectura, destructiveHint: false, openWorldHint: false },
    })),
  }));

  servidor.setRequestHandler(CallToolRequestSchema, async (req) => {
    const c = servidor.getClientVersion();
    const autor = autorDeEstaSesion(c ? `${c.name} ${c.version}`.trim() : undefined);
    const salida = ejecutar(req.params.name, req.params.arguments ?? {}, { autor });
    const { datos, imagen } = sinImagen(salida);
    return {
      content: [
        { type: 'text' as const, text: JSON.stringify(datos) },
        ...(imagen
          ? [{ type: 'image' as const, data: imagen.base64, mimeType: imagen.mime }]
          : []),
      ],
      isError: !salida.ok,
    };
  });

  servidor.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: [
      { uri: RECURSO_GUIA, name: 'Guía de Concreta Mediciones', mimeType: 'text/markdown' },
    ],
  }));

  servidor.setRequestHandler(ReadResourceRequestSchema, async (req) => {
    if (req.params.uri !== RECURSO_GUIA) throw new Error(`no hay ningún recurso ${req.params.uri}`);
    return { contents: [{ uri: RECURSO_GUIA, mimeType: 'text/markdown', text: textoGuia() }] };
  });

  return servidor;
}

/** Conecta el servidor a un transporte (stdio en el `.mjs`). */
export async function servir(version: string, transporte: Transport): Promise<Server> {
  const s = crearServidor(version);
  await s.connect(transporte);
  return s;
}
