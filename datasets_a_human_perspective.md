# Datasets
- project is aimed to create an app that allows to create subapps sharing the same `dataset`
- core main objective is to `distributely manage the dataset under its own rules and definitions`
- datasets stores `neurons` as its main source of information
- `neurons` are json formatted documents and code objects following an specific format and rules
- the app shape, what it does, and how data interact is defined on `dataset neurons`
    - actual running ts code is implemented on general use `core neuron definitions`, never on `dataset neurons`
    - the information to build an UI is stored on `dataset neurons`
    - the global state of the app is also stored on `dataset neurons`
- neurons are visualized on a `core ui`
    - a `core ui` is an engine used by an specific runtime: browser, cli, kotlin, swift
    - a `core ui` is the visualization and interaction layer for the user
    - two users using the same `core ui` but with a different dataset would see a very different app
    - we want to focus on browser ui for now
- `definitions` are neurons that:
    - shape new neurons
    - validate neurons on update
    - define default data for neurons that implement them
- ultimately, definitions are mean to be parsed into js objects that handle actions, validations and data fields
- `core definitions` are a special type of definition that lives on core codebase
    - core library code can use these definitions directly and assume they exist
    - they skip the parsing step since they are ready to use as code
    - `core definitions` has `key ids instead of uuids`
    - the `base neuron` is defined under the same rules as all other neurons
    - currently this the only definition that has `extends: 'reality'`, all other neurons shall extends something
- `custom definitions` are stored in the dataset as neurons, they use uuids
- neuron has `relations`
    - it is represented under the `has` key of the neuron
    - `core definitions` define relations prefixed by `_` and named with common kebab-case words, example: `_value`
        - `core definitions` are intended to define how new data is integrated to the dataset
        - primitives are defined under `core definitions` so we can control the pipe of each data type
        - primitives often match to an ui piece, like an input
        - a `name-string primitive neuron` with arguments allows to us to shape an user inputs using a set of rules
    - `custom definitions` are stored without prefix, using camel-case, example: `last_connection`
        - even if they could be render as `Last Connection` in the ui, they act as unique keyed relation
        - in case of renaming a relation, a new relation is created and same definition rules apply
        - the input of
- `core definitions` can include code implementation, `dataset definitions` can't
    - since this is a security risk, lets make sure we test arbitrary code execution is never possible
- `core definitions` ids are prefixed by a group, for example `core:neuron`, `primitive:timestamp`
- `fields`
    - `fields` are used to `store data inseparable from the neuron`
    - defined under `fields` on neuron definitions
    - when a neuron is created based on a definition, `props are stored under root level`
    - `created_at`, `name`, `deleted_at` are good examples of primitives
    - `fields only support primitives`
    - `primitives` are `definition neurons` that represent data
    - `primitives` are definitions of:
        - how an incoming value is parsed/processed to match a `representation`
            - some primitives can handle `null` inputs and generate an expected output (uuid gen)
        - how an `UI element shall behave` depending on `rules`
        - how a values can be represented
        - `primitives` can extend from others and add rules to the `parser pipeline`
        - `parser pipeline` is a higher order function pipeline, that validates/process rules
- `neuron relations`
    - relation live under `has` on definitions
- `neuron representations`
    - live under `as`
    - a `_default` property can be specified

# Base neuron on JSON
- `parser functions` can only be added by developers and are packed on the core library
    - thats why they don't use `_` prefix, `there aren't dataset defined parsers`
- an instance is created whenever a definition neuron uses the `parser pipeline`
- `parser pipeline` can `return early`
    - parsers run from the deepest neuron, following up by implementers parsers
    - parsers that return early cancel following parsers
    - parsers receive an injected `pipe` object
        - `pipe` includes `input`, `next()` callback and `args{}`
- following code representation is for conceptualization only, implementation is raw and incomplete
```ts
const core_neuron = {
  _id: 'core:neuron', // props defined by core use "_" 
  _extends: 'reality',
  _fields: {
    _id: 'core:neuron-id',
    _extends: { extends: 'core:neuron-id', default: 'core:neuron' },
    _name: { extends: "core:neuron-name", nullable: true },
    _fields: { extends: 'core:primitive-dictionary', nullable: true }, // neuron stores data without defining new
    _cached: { extend: 'core:primitive-dictionary', nullable: true }, //optional feature
    _relates: { extends: 'core:field-dictionary', nullable: true },
    _has: { extends: 'core:reference-dictionary', nullable: true },
    _parse: { extends: 'core:parsers-dictionary', nullable: true }, // open for ideas on how to implement
    _parent_id: { extends: "core:neuron-id", nullable: true },
    _deleted_at: { extends: "core:timestamp", nullable: true },
    _created_at: 'core:timestamp',
    _default: { extends: 'core:primitive-default', nullable: true }, // type of the primitive or function that returns it
    _as: { extends: 'core:function-dictionary', nullable: true}
  },
  _relates: {
    _logs: 'core:log-list'
  },
  _cache: { // core definitions can cache information about the neuron for easy access
    _is_core_definition: 'core:boolean'
  },
  _parse: { // functions running when parsing a neuron from dataset
    'classify': (pipe): void => {
      // parsers can be useful to store useful information about the neuron
      // this function checks regex to detect if neuron id is an uuid or a core definition id
      // this is a parser that doesn't mutate the piped input
      // sets _is_core_definition
    },
    use_default_on_null: (pipe): T => {
      // implementers can include or omit some parsers
      // if active is defaulted to false, parser is skipped if not mentioned
      // this function detects if the input is null and use the default if necesary
    }
  },
  _as: { // implementers can extend like this { "extend": "_string_template", expression: "${_name}" }
    _default: '_name',
    _last_log: '_logs[-1].message' //example of potential, not an actual feature/need
    _url: (url) => { // example usage }
    _string_template: (expression) => {} // code implementation lives here
  },
  _functions: { // implementers can extend
    _remove_relation: (neuron, {  }) => {
      // remove a relation taking in count field nullable rules
    } 
  }
}

const list = {
  _id: 'core:list',
  _extends: 'core:primitive',
  _default: [],
  _fields: {
    _items_extend: 'core:neuron' 
  },
  _parse: {
    items_extend: (pipe, { definition }) => {
      // 
    }
  },
  _as: {
    _string: () => {} // comma separated value or something
  }
}

const logList = {
  _id: 'core:log-list',
  _extends: 'core:list',
  _items_extend: 'core:neuron-log'
}

const neuronLog = {
  _id: 'core:neuron-log',
  _extends: 'core:neuron',
  _fields: {
    _event_type: 'core:neuron-log-event',
    _messsage: { extends: 'core:string', max: 299 },
    _triggered_by: { extends: 'core:user-id', nullable: true }
  },
}

const dictionary = {
  _id: 'core:dictionary',
  _extends: 'core:neuron',
  _fields: {
    _values_extend: 'core:neuron'
  }
}

const primitiveDict = {
  _id: 'core:primitive-dictionary',
  _extends: 'core:dictionary',
  _values_extend: 'core:primitive'
}

const fieldDict = {
  _id: 'core:field-dictionary',
  _extends: 'core:dictionary',
  _values_extend: 'core:field' 
}

const functionDictionary = {
  _id: 'core:function-dictionary',
  _extends: 'core:dictionary',
  _values_extend: 'core:function'
}

// a definition aimed to group other definitions
// this would be a good place to add shared functions between primitives
const primitive = {
  _id: 'core:primitive',
  _extends: 'core:neuron'
}

const boolean = {
  _id: 'core:boolean',
  _extends: 'core:primitive',
  _default: false,
  _parse: {
      // here we can define and how we treat any kind of input; string, boolean, null, undefined
      // all of that shall fallback to true or false
  }
}

const neuronId = {
  _id: 'core:neuron-id',
  _extends: 'core:string',
  _default: (prefix = 'neuron:') => { //generates a uuid compatible with the system },
  parse: {
    'core:primitive': { use_default_on_null: true }, // if parse pipeline receives null as input, it 
    'core:string': { max: 36 }
  },
  as: {
    url: () => { // example usage }
  }
}

const neuronName = {
  _id: 'core:neuron-name',
  _extends: 'core:string',
  _parse: {
    'core:string': { 
      max: 100,
      remove_any_other_special_characters: ['-']
   }
    'core:primitive': { use_default_on_null: true } // default from core:string
    }
  },
  _as: {
    _url: () => {} // example usage
  }
}

const coreString = {
  _id: 'core:string',
  _extends: 'core:primitive',
  _default: '',
  _parse: {
    'min': (pipe): string? => {
      // check string, if min is null, this does nothing
      // if min and input are set and input is less than min, this function returns null
      // this ends the pipeline if the next step doesn't accept null as input 
    }
    'max': (pipe): string? => {
      // check string, if max is null, this does nothing
      // if max and input are set and input exceeds max, this function trims and pipes the result
    },
    'remove_any_other_special_characters': (pipe): string => {
      // removes special characters when chars are passed
    },
    'to_camel_case': (pipe): string => {}
  },
  _as: {
    _base64: () => {} // example usage 
  }
}

const d = {
  _id: 'core:timestamp',
  _extends: "core:string",
  _parse: {
    // here we decide how to parse and store different date formats
  },
  _as: {
    _default => { // our date format for timestamps }
    _year: () => { // parse to js date and return the year }
  }
}

const widget = {
  _id: 'core:widget',
  _extends: 'core:neuron',
  _fields: {
    _ui_template: 'core:ui-definition-dictionary',
    _ui: 'core:ui-dictionary'
  }
}

const ui = {
  _id: 'core:ui',
  _extends: 'core:neuron',
  _fields: {
    // something related to uis
  }
}

// this is a simplification just for example purposes
const uiGridFSL = {
  _id: 'core:ui-full-screen-list',
  _extends: 'core:ui',
  _fields: {
    _list: { extends: 'core:list' }
    _item_fields: { extends: 'core:list', items_extend: 'core:field-list' }
  }
}

const uiGrid = {
  _id: 'core:ui-grid',
  _extends: 'core:ui',
  _fields: {
    _min_item_width: { extends: 'core:number', default: x },
    _height_unit: { extends: 'core:number', default: y },
    _gap: { extends: 'core:number', default: w },
  }
}
```
```json
// definition neuron in dataset
{
  "_id": "1xxxxxxxx", //uuid
  "_extends": "core:neuron",
  "_created_at": "2026-11-13 20:00:00" // whatever timestamp format
  "_name": "person",
  "_fields": {
    "first_name": "core:string", // no "_" prefix (not allowed)
    "last_name": "core:string" 
  }
  "_relates": {
    "mother": { "extends": "1xxxxxxxx", nullable: true }
  },
  "_as": {
    "full_name": { extends: "_string_template", expression: '${first_name} ${last_name}' } // "." implies a reference
    "description": { extends: "_string_template", expression: '${full_name} has a mother called Ms. ${mother.last_name}' } // "." implies a reference
  },
  "_functions": { // dataset neuron definitions can only implement core defined functions
    "orphan": { extends: "_remove_relation", relation: 'mother' }
  }
}


// data neuron implementing a definition
{
  "_id": "2xxxxxxxx",
  "_extends": "1xxxxxxxx",
  "_created_at": "2026-11-13 20:00:00" // whatever timestamp format
  "first_name": "David",
  "last_name": "Hdz",
  "_has": {
    "mother": "3xxxxxxxx" // another data neuron
  }
}

// now a list of persons
{
  "_id": "4xxxxxx",
  "_extends": "core:list",
  "_items_extend": "1xxxxxxxx"
}

// a widget is a core definition that can define an ui
{
  "_id": "5xxxxx",
  "_extends": "core:widget",
  "_name": "orphanator",
  "_fields": {
    "total_orphaned": { "extends": "core:small-int", "default": 0 }
  }
  "_relates": {
    "person_list": { "extends": "core:list", "items_extend": "1xxxxxxxx"} // list of persons
  },
  "_ui": { "extends": "core:ui-list-with-actions", "items_extend": "1xxxxxxxx" },
  "_functions": { // similar to parsers, a function pipeline can be created, messaging results back, returning early, or return expected errors on each step
    "orphan-item": [ // dataset definitions can only access to core definition functions, never create new
      { "extends": "core:function-query", "list": "person_list", "action": ["first_with", "mother"] } // a very lazy idea, to be refined
      "person_list[-1].orphan" // expected to fail if no items, cut the execution
      "total_orphaned._increment", // runs on success 
    ]
  }
}

// implementation of the widget
{
  "_id": "6xxxxx",
  "_extends": "5xxxxx",
  "_name": "orphanator implemented",
  "_ui": { "extends": "core:ui-list-with-actions", "items_extend": "1xxxxxxxx" }
  "person_list": 
  "_has": {
    "person_list": "4xxxxxx"
  }
}
```

```ts

const function = {
  _id: 'core:function',
  _fields: {
    _execute: 'core:function-execute'
  }
}

const queryFunction = {
  _id: 'core:function-query',
  _extends: 'core:function',
  _fields: {
    query: { }, // tbd
  },
  _relates: {
    _parent: 'core:neuron'
  },
  _execute: [
    // here we can define a pipeline of steps to execute the query, each step can be a function or a core function
  ]
}

const uiGrid = {
  _id: 'core:ui-list-with-actions',
  _extends: 'core:ui',
  _fields: {
    _headers: { extends: 'core:list', items_extend: 'core:string' },
  },
  _relates: {
    _list: 'core:list'
  }
}

const smallInt = {
  _id: 'core:small-int',
  _extends: 'core:primitive',
  _functions: {
    _increment: (neuron, { value=1 }) => {} 
  }
}
```

# Grid UI system
- Layout: a list of blocks plus a few global settings
    - Settings
        - Gap: the space between blocks
        - Height unit: the fixed height of one vertical step (e.g. 48px)
        - Minimum block width: the narrowest a block may get before it widens (e.g. 160px)
    - Blocks
        - Each block has a unique name
            - The UI uses the name to decide which component to show
        - A block stores only its size and its order, never its position
            - Positions are calculated, so the same data works at every screen size
- Rows
    - Each block belongs to a row (a number)
    - Rows are drawn top to bottom in ascending order
    - Blocks are placed in a row in the order they appear in the list
    - Rows stack downward with no height limit
        - If they don't fit on screen, the page scrolls
    - A row is as tall as its tallest content
- Width (w)
    - The screen is split into 12 equal columns
    - w: 1 to w: 12 means the block is that many columns wide
    - w: 0 means "take the space left on this line"
        - If the block is alone, it's full width
        - If other blocks follow it on the line, it leaves room for them
        - Can be used as an empty spacer to push other blocks to the right
- Height (h)
    - h: 1 and up is a fixed number of height units
        - The block is the same physical height on every device
    - h: 0 changes meaning with the screen size
        - On large screens it fills
            - If a row has only h: 0 blocks, the row fills the leftover screen height
            - If the row also has fixed blocks, the h: 0 block stretches to the row's height
        - On small screens it's as tall as its content
- Placement
    - Each block goes into the first free spot
        - The search runs top to bottom, then left to right
    - Short blocks stack beside a tall one
        - Example: three 1-unit indicators stack next to a 4-unit avatar
    - Some empty cells can be left behind
- Responsive behaviour
    - Screen sizes
        - Small: under 600
        - Medium: 600 to 1023
        - Large: 1024 and up
        - The size is measured from the parent container, not the device
    - Automatic widening
        - A block that gets narrower than its minimum width widens
            - It snaps to a clean width: 3, 4, 6 or 12 columns
        - On narrow screens most blocks end up full width, so the layout becomes a simple vertical stack
    - No thin gaps
        - Leftover space on a line that is too narrow to use goes to the block next to it
    - Per-size overrides
        - Optional changes for one screen size only
            - A different width, height or row
            - Hide or show a block
        - Values set here are used exactly as written, with no automatic widening
- Nesting
    - A block can contain its own list of blocks
    - The inner layout follows the same rules
        - Its parent block acts as its container
        - Its screen size comes from the parent block's width
    - Use nesting when something must sit beside several rows (e.g. a sidebar)
- How it is built
    - Calculator: one shared function
        - Input: the layout data, plus the container width and height
        - Output: column, span, line and height for every block
        - It must give identical results on every platform
            - Every platform runs the same set of test cases to prove it
    - Renderer: one thin layer per platform
        - It only puts each block where the calculator says
        - Web uses CSS grid
        - Mobile uses each platform's own custom layout tool 
