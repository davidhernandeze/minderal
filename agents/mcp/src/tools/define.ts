import type { McpServer } from '@modelcontextprotocol/server'
import * as z from 'zod'
import type { Context } from '../context.js'
import { ToolError } from '../errors.js'
import { failure, respond } from '../output.js'

/**
 * What a tool does, for its annotations and for --read-only:
 * - `read` reads, and changes nothing anywhere;
 * - `local` changes only this server's own state (logging in, opening a connection): kept in read-only mode;
 * - `write` writes to a dataset or an orchestrator, and can be undone or redone;
 * - `destructive` cannot be undone, and runs only with `confirm: true`.
 */
export type ToolKind = 'read' | 'local' | 'write' | 'destructive'

export interface ToolSpec<Shape extends z.ZodRawShape> {
  readonly name: string
  readonly title: string
  readonly description: string
  readonly input: Shape
  readonly kind: ToolKind
  /** A write that removes something, but that can be undone (a delete, restored later). */
  readonly removes?: boolean
  readonly idempotent?: boolean
  /** It reaches an orchestrator or other nodes. */
  readonly network?: boolean
  /** For a destructive tool: whether these arguments need confirm (all do, by default). */
  readonly needsConfirm?: (args: z.infer<z.ZodObject<Shape>>) => boolean
  /** What to tell the agent to confirm with the user, for these arguments. */
  readonly confirmText?: (args: z.infer<z.ZodObject<Shape>>) => string
  run(args: z.infer<z.ZodObject<Shape>>, ctx: Context): Promise<unknown>
}

export type AnyTool = ToolSpec<z.ZodRawShape>

export function tool<Shape extends z.ZodRawShape>(spec: ToolSpec<Shape>): AnyTool {
  return spec as unknown as AnyTool
}

/** The tools this server registers: all of them, or with --read-only those that write nothing. */
export function registered(tools: readonly AnyTool[], readOnly: boolean): AnyTool[] {
  return tools.filter((one) => !readOnly || one.kind === 'read' || one.kind === 'local')
}

export function register(server: McpServer, ctx: Context, spec: AnyTool): void {
  const shape = spec.kind === 'destructive' ? { ...spec.input, confirm: z.boolean().optional().describe('true, once the user agreed to this: it cannot be undone') } : spec.input
  server.registerTool(
    spec.name,
    {
      title: spec.title,
      description: spec.description,
      inputSchema: z.object(shape),
      annotations: {
        title: spec.title,
        readOnlyHint: spec.kind === 'read',
        destructiveHint: spec.kind === 'destructive' || spec.removes === true,
        idempotentHint: spec.idempotent ?? spec.kind === 'read',
        openWorldHint: spec.network ?? true,
      },
    },
    async (args: Record<string, unknown>) => {
      try {
        if (spec.kind === 'destructive' && (spec.needsConfirm?.(args) ?? true) && args['confirm'] !== true) {
          const what = spec.confirmText?.(args) ?? spec.title
          throw new ToolError('confirm_required', `${what}: this cannot be undone. Ask the user first; call again with confirm: true only once they agreed.`)
        }
        return respond(await spec.run(args, ctx))
      } catch (error) {
        return failure(error, ctx.config.home)
      }
    },
  )
}

// shared input pieces
export const datasetArg = z.string().optional().describe('The connection to use: its name, dataset id or cluster id. The current one when left out.')
export const orchestratorArg = z.string().optional().describe('The orchestrator URL (<base>/<orchestrator id>). The configured or current one when left out.')
export const clusterArg = z.string().optional().describe('A cluster id. The cluster of the current connection when left out.')
export const idArg = z.string().describe('A neuron id: data:<uuid>, def:<uuid> or core:<name>')
export const revArg = z.string().describe('The revision it starts from, as read: the write is refused as "behind" when it moved since')
export const placeArg = z
  .union([z.enum(['first', 'last']), z.object({ before: z.string() }), z.object({ after: z.string() })])
  .optional()
  .describe('Where it goes among its siblings or in the list: "first", "last", { "before": id } or { "after": id }')
export const limitArg = z.number().int().min(1).max(200).optional().describe('At most this many (default 50)')
export const offsetArg = z.number().int().min(0).optional().describe('Skip this many (default 0)')
export const jsonObject = z.record(z.string(), z.unknown())
