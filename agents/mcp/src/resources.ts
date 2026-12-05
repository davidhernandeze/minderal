import { BUNDLE_SCHEMA, catalogText, COOKBOOK, findCatalog, guide, recipe, rule, ruleText } from '@minderal/kit'
import { ResourceTemplate, type McpServer } from '@modelcontextprotocol/server'

/** The kit as resources, for clients that read them: catalog, guide, cookbook, bundle schema and rules. */
export function registerResources(server: McpServer): void {
  const text = (uri: URL, body: string, mimeType = 'text/markdown') => ({ contents: [{ uri: uri.href, mimeType, text: body }] })

  server.registerResource('catalog', 'minderal://kit/catalog', { title: 'Core definitions', description: 'Every core definition an author can extend or use, with its parameters', mimeType: 'text/markdown' }, async (uri) => text(uri, catalogText(findCatalog())))
  server.registerResource('guide', 'minderal://kit/guide', { title: 'Author guide', description: 'How to author a Minderal dataset, citing its rules', mimeType: 'text/markdown' }, async (uri) => text(uri, guide()))
  server.registerResource('bundle-schema', 'minderal://kit/schema/bundle', { title: 'Bundle JSON Schema', mimeType: 'application/json' }, async (uri) => text(uri, JSON.stringify(BUNDLE_SCHEMA, null, 2), 'application/json'))
  server.registerResource(
    'cookbook',
    new ResourceTemplate('minderal://kit/cookbook/{name}', {
      list: async () => ({ resources: COOKBOOK.map((one) => ({ uri: `minderal://kit/cookbook/${one.name}`, name: one.name, title: one.title, description: one.description, mimeType: 'application/json' })) }),
    }),
    { title: 'Cookbook recipe', description: 'A worked bundle that checks clean', mimeType: 'application/json' },
    async (uri, variables) => {
      const found = recipe(String(variables['name']))
      if (found === undefined) throw new Error(`No recipe ${String(variables['name'])}`)
      return text(uri, JSON.stringify(found, null, 2), 'application/json')
    },
  )
  server.registerResource(
    'rule',
    new ResourceTemplate('minderal://rules/{id}', { list: undefined }),
    { title: 'Rule', description: 'A rule of the specifications by id, such as DS-24.16', mimeType: 'text/markdown' },
    async (uri, variables) => {
      const found = rule(decodeURIComponent(String(variables['id'])))
      if (found === undefined) throw new Error(`No rule ${String(variables['id'])}`)
      return text(uri, ruleText(found))
    },
  )
}
