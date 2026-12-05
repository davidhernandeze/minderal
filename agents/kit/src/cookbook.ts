import crm from './cookbook/crm.json' with { type: 'json' }
import familyTree from './cookbook/family-tree.json' with { type: 'json' }
import inventory from './cookbook/inventory.json' with { type: 'json' }
import notesList from './cookbook/notes-list.json' with { type: 'json' }
import readingClub from './cookbook/reading-club.json' with { type: 'json' }
import staffDesk from './cookbook/staff-desk.json' with { type: 'json' }
import taskTracker from './cookbook/task-tracker.json' with { type: 'json' }
import type { Bundle } from './bundle/types.js'

/** A worked bundle: a small app an agent can copy from. Every recipe checks clean and applies (tests/cookbook.test.ts). */
export interface Recipe {
  readonly name: string
  readonly title: string
  readonly description: string
  readonly ops: Bundle
}

export const COOKBOOK: readonly Recipe[] = [notesList, readingClub, crm, inventory, familyTree, taskTracker, staffDesk] as unknown as Recipe[]

export function recipe(name: string): Recipe | undefined {
  return COOKBOOK.find((one) => one.name === name)
}

/** One line per recipe: its name and what it shows. */
export function cookbookIndex(): string {
  return COOKBOOK.map((one) => `${one.name}: ${one.description}`).join('\n')
}
