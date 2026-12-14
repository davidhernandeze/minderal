# Core UI specification

The engine that shows a dataset on one runtime and turns user interaction into
neuron writes. Rule ids use the prefix `UI-`. Document conventions follow `dataset.md` §0. What a
dataset holds for its UI is specified in `dataset.md` §6 and §7.

## §1 The engine

- **UI-1.1** A core UI is an engine for one runtime. It shows a dataset and turns user
  interaction into neuron writes.
- **UI-1.2** A core UI uses exactly one core, in its own runtime, and reaches the dataset only
  through it. It MUST NOT read or write storage directly.
- **UI-1.3** A core UI declares the UI definitions it supports. For an element of one it does not support, it
  uses the nearest definition in that one's chain that it does, with the attributes that one declares and,
  when it takes them, the children. With none, it shows the generic element (`dataset.md` DS-3.16) and says
  this core UI cannot display it.
- **UI-1.4** The rules of this document apply to every runtime unless a rule names one. Only the
  browser runtime is specified for now.

### Rationale

- **UI-1.2** The core enforces the dataset rules (`dataset.md` DS-3.8). A core UI that went around
  it could store neurons no rule checked.
- **UI-1.3** Runtimes differ in what they can draw: a CLI cannot show everything a browser can.
  A danger button drawn as a button still works. Past that,
  the generic element is one fallback for every case where something cannot be shown.

### Deferred

- The browser runtime's specifics, and other runtimes (CLI, Kotlin, Swift). Planned.

## §2 Themes

- **UI-2.1** The theme variables are those of `dataset.md` DS-7.9, with their names, and those that authors
  add (`dataset.md` DS-7.6). All are colors.
- **UI-2.2** A core UI applies exactly one theme at a time to a dataset, chosen as `dataset.md` DS-7.5 says. It
  MUST let a person switch between light and dark, where the app places a `core:ui-theme-switch` (`dataset.md`
  DS-23.31); what it picks for each is the theme DS-7.5 gives that system
  setting, so an app's own `@light_theme` and `@dark_theme` are what a person switches between.
- **UI-2.3** Where a neuron styles an element, it references a theme variable by name
  (`dataset.md` DS-6.5). The core UI shows the value the active theme gives that variable.
- **UI-2.4** When the active theme has no variable of the referenced name (`dataset.md` DS-7.7), or is not given a
  value for it, the core UI MUST still show the element, with the default of `core:color`.
- **UI-2.5** What an element draws over a `@background` that it sets, or over the color of its severity, with no
  `@color` of its own, has the color of `@text` or `@background` of the theme, whichever has the higher
  contrast ratio with it as WCAG 2.2 defines it, and `@text` when they are equal. A color that is not
  opaque is first blended over the theme's `@background`.
- **UI-2.6** A core UI uses the `@mode` of the theme for what it does not draw itself, such as scroll bars.
- **UI-2.7** The look of every component uses theme variables for its colors, and no others.

### Rationale

- **UI-2.1** A fixed, named set of variables is what lets any theme work with any dataset: a
  dataset references `@accent`, and every theme says what `@accent` is.
- **UI-2.4** Custom variables can be missing from a theme, since keeping themes complete is up to
  authors. A missing value must never stop an element from showing, and every core UI must show
  the same thing in its place.
- **UI-2.5** A variable for the text over each other variable would double the list, and a theme could get any of them
  wrong.

### Deferred

- Variables that are not colors, such as fonts, spacing and corners. Added on demand (`dataset.md` DS-10.7).

## §3 Safe rendering

A core UI shows dataset values, and dataset values can come from anyone the dataset is shared
with. These rules keep every value on screen as data. Together with `dataset.md` §13 they make
up the guarantee that a dataset never runs code.

- **UI-3.1** A core UI renders every dataset string as text. It MUST NOT pass a dataset value to
  an API that parses markup or code. In the browser these are at least: `innerHTML`,
  `outerHTML`, `insertAdjacentHTML`, `document.write`, `srcdoc`, `v-html` and its equivalents in
  other frameworks, and event handler attributes.
- **UI-3.2** A core UI follows or loads a URL taken from a dataset value only when its scheme is
  `https`, `http` or `mailto`. Any other URL, such as `javascript:` or `data:`, is shown as text
  and never followed or loaded.
- **UI-3.3** A dataset value reaches a style only as the value of a theme variable (`dataset.md`
  DS-6.5), and only after it has parsed as the variable's type.
- **UI-3.4** A theme value that does not parse as its variable's type is treated as missing: the
  core UI uses the type's default (UI-2.4).
- **UI-3.5** Formatted text is stored as a structured value of a core type, a tree of nodes each of a kind the core
  library defines, or as a markdown text (`dataset.md` §30), which the library's own grammar reads into pieces;
  never as markup. A core UI builds its elements node by node, and renders every string inside a node or a piece as
  text (UI-3.1). Links follow UI-3.2.
- **UI-3.6** New kinds of formatted text node come only with the core library (`dataset.md`
  DS-13.2). A core UI that meets a node kind it does not support shows that node's text without
  formatting.

### Rationale

- **UI-3.1** In a browser, markup is code: one value passed as HTML can run script with the
  user's full access to the dataset. Rendering as text closes that path entirely.
- **UI-3.2** A link is code when its scheme is `javascript:`. A short allowlist is easier to keep
  safe than a blocklist.
- **UI-3.3, UI-3.4** CSS can load URLs and, in old engines, run code. A value that parsed as a
  color is a color and nothing else.
- **UI-3.5, UI-3.6** Authors need bold, links and lists, and markup is how injection happens. A
  tree of known nodes carries the formatting with no markup to escape. New kinds of formatting
  arrive the way all behavior does, with the library.

### Deferred

- The formatted text type: its node kinds and their attributes. Not yet specified.

## §4 Drawing

The core works out elements (`dataset.md` §23). A core UI draws them.

- **UI-4.1** A core UI gets elements from its core: their UI definition, attributes, children in order,
  thing, what was left out, the label of a field in a form (`dataset.md` DS-23.28), and for a grid, the output of the calculator (`dataset.md` DS-23.48). It gives the width and the height of the container when it asks for a part: its space (`dataset.md` DS-23.40). A part asked for at a size says the sizes for which it would be the same, `holds_for`: a least and a greatest width and height, each in rem or `null`, the greatest ones exclusive, from the bounds of every area threshold the core chose by (`dataset.md` DS-23.41), mapped back through the cells and gaps that lie between. It MUST NOT read entries of `@to` by itself.
- **UI-4.2** A core UI draws each element in its own way on its runtime, following the meaning of its
  definition (`dataset.md` DS-23.26). Every core UI shows what an icon is read as (`@text`) when it cannot draw
  the icon, and gives it to assistive technology.
- **UI-4.3** A core UI draws every child that an element holds, in their order.
- **UI-4.4** When a neuron that an element read changes in the copy, a core UI asks for that element again,
  and keeps its UI state, such as which nodes are open.
- **UI-4.5** Which nodes are open, where each grid is scrolled, and what is open in the content are UI state
  (`dataset.md` DS-4.6). What is typed in an input is UI state until it is an edit of an instance (`dataset.md`
  DS-18.9).
- **UI-4.6** Opening a neuron (`dataset.md` DS-23.24) shows it in a workspace on that device (`dataset.md`
  DS-23.32, DS-29.7). A core UI MUST let a person go back to what was open before.
- **UI-4.7** A core UI runs an event only when a person does it, once each time, and shows what its report says
  (`dataset.md` DS-24.21): its `@report`, or why it failed. A run that ends well with no `@report` needs no word. While an asynchronous function waits, it shows that it does and lets the person cancel it.
  Before it runs a function on a neuron with unsaved edits, it saves them or asks (`dataset.md` DS-24.15).
- **UI-4.8** A core UI MAY show what an element left out, such as to the author of the definition. It MUST NOT
  stop showing the rest.
- **UI-4.9** When an author sets a definer value, as a neuron is created or later, a core UI offers to copy it
  (`dataset.md` DS-26.7) or keep it, and shows what its output is. In `@fields` and `@from` it only copies
  (`dataset.md` DS-26.8). Before a copy replaces a definition that was
  edited, it says so.
- **UI-4.10** A core UI MAY ask for any representation of a thing at any time, such as its `core:ui-button` for a
  place too small for what it got. When a part is left out as `does_not_fit` (`dataset.md` DS-26.11), it asks the
  same thing for its `core:ui-button`, when it has one (`dataset.md` DS-23.27), at the same size.
- **UI-4.11** Where the app's sidebar lies over the whole frame, a fixed child (`dataset.md` DS-23.31, DS-23.47), a core
  UI closes it once a person opens a favorite from it, in the workspace in focus, on a new tab or on a new pane, or
  opens a preset or adds a widget of one from it (DS-28.16), or opens the cluster from its cloud (UI-7.1), by setting `@sidebar_hidden` to `true`. Where it stands beside the main column, it stays open. It is the core UI that
  knows which: the same favorites, asked for alone, do not say where the sidebar stands.
- **UI-4.12** A part asked for again at an address that leads to nothing now (`dataset.md` DS-23.30) is one whose
  holder changed since it was drawn, as when a person switches tabs quickly, and that holder is being drawn again
  without it: a core UI keeps showing what it showed until then, and shows no error for it.
- **UI-4.13** Of the modals over one workspace (`dataset.md` DS-23.63), the one opened last stands over the others,
  wherever each is written.

### Rationale

- **UI-4.1** Layers, paths and limits are the same on every runtime when one place works them out.
- **UI-4.13** A modal opened under one already open would look like a click that did nothing.
- **UI-4.10** A neuron held in less room than its UI needs still shows, as the smallest form it has, and opens.
- **UI-4.2** A core UI for a screen reader, a terminal or a phone each need another abstraction. What an
  element means is fixed, and how it is drawn is theirs.

### Deferred

- How a core UI stores what is open, such as in the address of a browser. → the browser runtime.
- The icons a core UI must have, and the one shown for a name it lacks. Not yet specified.
- How a person customizes a UI in place, which writes the `@to` of the neuron shown. Not yet specified.

## §5 Sizes

- **UI-5.1** Every length in a dataset is in **rem**: a `core:size` of 1 is the **base size** of the core UI, in the
  logical pixels of its runtime (CSS px, Android dp, iOS pt). It is the runtime's default text size, 16 on the web,
  so it follows what a person set for text on the device. A runtime MAY choose a larger default for a screen seen
  from afar, such as a television.
- **UI-5.2** A person MAY change the base size on a device, as far as the device can draw it, and a core UI SHOULD
  let them, where the app places a `core:ui-zoom` (`dataset.md` DS-23.26, DS-23.31): each a step of a quarter larger
  or smaller. It is UI state (`dataset.md` DS-4.6): it is not replicated and changes no neuron.
- **UI-5.3** Every length a core UI draws is a multiple of the base size: text, spaces, icons, controls and the
  settings of a grid. Changing it scales the whole UI, up to one button that fills a screen. Only a line of one
  device pixel, such as a border, MAY stay as it is.
- **UI-5.4** A core UI measures a container in rem, its length divided by the base size. Area thresholds apply
  that way (`dataset.md` DS-23.41), so a larger base size gives the form of a smaller space.
- **UI-5.5** A runtime without lengths, such as a terminal, maps rem to what it has, such as characters and lines.
- **UI-5.6** A core UI takes the size of its window from its runtime, or from a setting it is started with, such as
  an environment variable, that gives the intended width and height in logical pixels. It then draws as for that
  size, whatever the device.
- **UI-5.7** A core UI follows the size of its window and of the area of its content. When either leaves the range
  that the part in it holds for (UI-4.1), it asks for that part again, and keeps the UI state (UI-4.4); within that
  range it need not. In a desktop app, a person MAY resize a window freely.

### Rationale

- **UI-5.1** The base size is the one setting that people, renderers and devices tune. Nothing in a dataset
  depends on the pixels of one screen.
- **UI-5.2** A countdown on a television across a room is a watch seen from far away: one number, in large type.
- **UI-5.6** A setting at start lets one test or preview a watch layout on a desktop.
- **UI-5.4** Text twice as large on the same screen leaves room for half as much, so the layout must see half
  the width.
- **UI-5.7** A part says how long it holds, so a core UI resized by a pixel asks for nothing, and one that crosses
  a threshold asks at once.

### Deferred

- The text sizes of the core UI, and which elements MAY set one. Not yet specified.
- The name and form of the setting of UI-5.6. → each runtime.

## §6 Grids

A core UI draws a grid from the output of the calculator (`dataset.md` DS-23.50), and decides nothing about where
its children go.

- **UI-6.1** A core UI draws each child of a grid at the cells that the output gives it, and does no ordering,
  inverting or fitting of its own. A child that is left out is not drawn.
- **UI-6.2** The tracks of a divided axis are equal, sharing the length of the grid less its gaps. A track of an
  axis that grows is as long as the longest of its least length and of what each child in it with a `null` length
  needs. `@gap` lies between tracks, in rem (UI-5.3).
- **UI-6.3** A core UI clips each grid to its area, and scrolls one that sets `@scroll_x` or `@scroll_y`
  (`dataset.md` DS-23.46). A divided axis that is given no limit takes the visible length of the nearest grid that
  scrolls on that axis, or of the window.
- **UI-6.4** Fixed children are drawn on an overlay of the area that the grid shows, which does not scroll with it,
  over what the grid holds, the later over the earlier. A cell of the overlay that no fixed child takes lets every
  input through to what is under it.
- **UI-6.5** Each runtime draws grids with its own layout tool:

  | runtime | tool |
  | --- | --- |
  | browser | CSS grid: `minmax(0, 1fr)` for a divided track, `minmax(<least>rem, auto)` for one that grows, `gap` in rem, `grid-column` and `grid-row` from the output, `overflow` for clipping and scroll, and the overlay as a grid over the area with `pointer-events: none`, its children `auto` |
  | Android | a Compose `Layout` |
  | iOS | a SwiftUI `Layout` |
  | terminal | characters and lines (UI-5.5) |

- **UI-6.7** A `core:ui-flex` (`dataset.md` DS-23.72) is the one place a core UI lays children out itself: it puts them
  one after another in their order, each as wide as it needs up to the most an item is, in the space its cell gives,
  wrapping or not, with the runtime's own layout tool, as a browser does with CSS flexbox. Where each lands MAY differ
  between runtimes; the order, the most an item is, and whether it wraps never do.
- **UI-6.6** Every core UI draws the cases of `dataset.md` DS-23.51 at a stated size, with children of set lengths,
  and the boxes it draws are compared in rem. Cells are the same on every runtime. A drawn length MAY differ by
  the rounding of one device pixel.

```css
.grid  { display: grid; gap: 1rem; grid-template-columns: repeat(1, minmax(0, 1fr));
         grid-template-rows: repeat(12, minmax(0, 1fr)); }
.title { grid-column: 1 / span 1; grid-row: 1 / span 2; overflow: hidden; }
.items { grid-column: 1 / span 1; grid-row: 3 / span 10; overflow-y: auto; }
.over  { position: absolute; inset: 0; display: grid; pointer-events: none;
         grid-template-columns: repeat(12, minmax(0, 1fr)); grid-template-rows: repeat(12, minmax(0, 1fr)); }
.add   { grid-column: 12 / span 1; grid-row: 12 / span 1; pointer-events: auto; }
```
The first case of `grid-cases.json`, the titled list, in a browser.

### Rationale

- **UI-6.1** A renderer that placed by itself would differ from the others in the cases no test covers.
- **UI-6.4** An overlay of twelve by twelve covers the whole grid: without passing input through, one fixed button
  would make everything under it dead.
- **UI-6.6** Fonts differ between runtimes, so tests use set lengths: what they compare is placement, not text.
- **UI-6.7** Only a runtime knows how wide a text is: a flex lets items take their own width, which the core cannot
  work out, at the cost of placement that is the same everywhere.

### Deferred

- The tool and the cases of each runtime other than the browser. → each runtime.

## §7 Clusters

- **UI-7.1** Where the app places a `core:ui-cluster-switch` (`dataset.md` DS-23.31), a core UI shows the `cloud` UI
  icon and a switch beside it: on while the dataset is in a cluster, its orchestrator another node than this core's
  own (`cluster.md` CL-1.2), and then it cannot be turned off for now; a click on it, on, opens the cluster's
  `core:cluster` neuron (`cluster.md` CL-1.8) as a favorite opens (`dataset.md` DS-28.13), once the main node has
  written it. While on and this core cannot reach its
  orchestrator, as its channel tells (`cluster.md` CL-3.1), the switch, still on, is drawn in the danger color and says
  `Offline` beside it, until it can again. Off, a click opens the core UI's own form, over
  the whole app and no part of the dataset: the orchestrator's dataset invitation, `<base>/<orchestrator id>?add=<token>`,
  and the username and password of the first admin. The core UI checks that the invitation is one before it sends
  anything, then attaches the dataset (`cli.md` §6) and draws the member core it gives from then on, the switch on.
  Escape, or Cancel, closes the form while nothing is under way, and a
  refusal shows in it.

- **UI-7.2** Where an element is a `core:ui-node-status` of a `core:node` (`dataset.md` DS-23.26), a core UI shows
  whether that node is online, since when, and whether its copy publishes, as its core knows from what the orchestrator
  tells over the channel (`cluster.md` CL-3.1, §11), and shows it again whenever that changes. None of it is written to
  the dataset. A node the cluster no longer has is shown as gone.
- **UI-7.3** Where an element is a `core:ui-invite`, a core UI shows a text button (`dataset.md` DS-23.71) that makes an invitation of its `@target`:
  a device, a user, an admin, a dataset, or a trusted node. A device is shown to any user who owns this node
  (`cluster.md` CL-1.8), and makes a device link of theirs (`cli.md` CLI-5.3), so they open the same dataset on another
  device as a node of their own. Every other target is shown only while that user has the role `admin`. Where it may
  not be shown, or the node has no owner yet, it shows nothing, and shows again once that changes. A click opens a modal over the whole panel of the workspace it stands in, as
  `core:ui-modal` is drawn (`dataset.md` DS-23.63), which asks for the password of the user who owns this node, by their
  username, each time; the core logs in with it (`cli.md` CLI-4.3), makes the invitation through the orchestrator's API,
  and keeps no session. A wrong password, or a refusal, shows in it and makes nothing. What it gives is shown there once,
  as this app's join link (`app.md` APP-7.1), to copy, and, for a device, a user or an admin invitation, as a QR code of that
  link, dark on white in every theme, to scan on the new device; it is never written to the dataset, where it would replicate;
  for a trusted node, which only `minderal node` joins with (`cli.md` CLI-5.4), it is the command that starts that node,
  `minderal node '<url>?cluster=<id>&token=<invitation>'` (CLI-7.1), in single quotes for a shell, to copy and run where the node
  lives. Done, its close button, or Escape closes it.

### Rationale

- **UI-7.1** Starting a cluster hands the dataset to an orchestrator and changes which core draws it: the core UI,
  which holds the core, does it, and the dataset only says where its switch stands.
- **UI-7.2** Presence changes every few seconds: written to the dataset, it would replicate to every copy and stay in
  its history long after it was true. The orchestrator already tells it to every node.
- **UI-7.3** Managing a cluster is the orchestrator's: a password asked at each action keeps it so, with no session left
  on a device that anyone may pick up. The orchestrator makes every invitation but a device link for an admin alone, so
  a button nobody else can use is not shown to them; a device link any user makes for themselves, to reach their
  dataset from each of their devices.

## §8 Markdown editor

How a core UI edits a markdown text (`dataset.md` §30, DS-23.78).

- **UI-8.1** A person types in a text box that holds the text as written, transparent but for its caret and
  selection, over the same text drawn as it reads. Both lay the text out alike, with one font, size, spacing and
  line height and no wrapping, and the pieces of each line keep its characters (`dataset.md` DS-30.5), so each
  character is drawn where it is typed. Drawing changes colours, weight and style, never a width. A line wider than
  the editor scrolls across, and the text box itself never scrolls.
- **UI-8.2** It draws again only the lines that changed, at most once a frame, so the last edit always shows and
  none waits for another.
- **UI-8.3** Its keys are those of DS-30.9, made through the browser's own edits so its undo keeps them:

  | keys | what they do |
  | --- | --- |
  | Enter, Backspace, a character that opens a pair | DS-30.9 |
  | Tab, Shift+Tab | indent and outdent the lines the selection touches, two spaces |
  | Alt+↑, Alt+↓ | move the line, past deeper ones |
  | Ctrl+Shift+↑, Ctrl+Shift+↓ | move the line into the block beside it |
  | Ctrl+D, Alt+Shift+↓, Alt+Shift+↑ | copy the lines below, or above |
  | Alt+Shift+Backspace | delete the lines |
  | Home, End; with Ctrl or ⌘ | the start or end of the line, of the text; with Shift the selection grows |

  An on-screen keyboard that does not report Enter and Backspace as keys has them caught as they write.
- **UI-8.4** A mark is drawn as a chip of the neuron it names, its icon and name, or of the field it reads, its
  value, as wide as the mark is written, so the text after it stays in place; while the caret is in it, the mark
  shows as written. A dot that starts a word lists the neurons a mark may name, as a neuron text does
  (`dataset.md` DS-23.65), right after a mark that mark's fields, and `.@` the fields of the neuron it edits; the one
  chosen is written in place of the dot and what follows it.
- **UI-8.5** Ctrl or ⌘ and a click opens a link in a new window (UI-3.2), or the neuron a mark names in a new tab of
  the pane in focus. With the caret on a link, where it goes shows below it. A code block's opening fence has a
  button that copies the lines between its fences.
- **UI-8.6** It saves as a text input does (`dataset.md` DS-23.61). What another person saves comes in while nothing
  written here waits to be saved, the caret where it was, or at the end when it was at the end.
- **UI-8.7** A gutter at the left has a row for each line shown, as tall as it. Each line that folds has a toggle
  there, which folds it or opens it (`dataset.md` DS-30.11). A folded line shows how many lines it holds after its
  end, and a folded code block's copy button copies what it holds.
- **UI-8.8** Folding takes the lines out of the text box, and a caret inside goes to the end of the line that folds
  them. What it saves is the text with every fold put back. The editor keeps its folds through the core's `@fold` and
  `@unfold`, so the same lines show folded the next time it is drawn on this device.
- **UI-8.9** A bar on top of the text holds outdent, indent, move up and move down, which act on the caret's line as
  their keys do and are disabled where they do nothing. It also holds A− and A+, which run `@smaller` and `@larger`,
  and line numbers, a two-state icon button (`dataset.md` DS-23.66) that runs `@toggle_line_numbers`. Line numbers
  show in the gutter, the caret's in the accent colour. The bar never takes the caret from the text, so an on-screen
  keyboard stays open. It stays at the top of the editor while the editor scrolls, its buttons small, with no border
  or shadow, on a background a shade off the page's; the text under it is on a lighter shade of its own, which tells
  where it is written.
- **UI-8.10** A text kept in sections (`dataset.md` DS-30.13) saves as a text input does, by running its `@save`
  given `text`, the whole text, and `base`, the text it was written from: what was stored when they began writing,
  then what it saved last. It reads what is saved as one text, so a person sees no seam between sections, and takes
  in what is stored, what others wrote merged in (`dataset.md` DS-30.14), whenever nothing waits to be saved.

### Rationale

- **UI-8.1** A text box keeps everything a person expects of one: the caret, selection, undo, spelling, input methods
  and on-screen keyboards. Drawing the same characters under it, in place, shows the text as it reads without taking
  any of that away.
- **UI-8.2** Drawing a long text whole at every key would lag behind the typing.
- **UI-8.8** A fold that only hid lines in the drawing would leave them in the text box, where the caret would still
  walk through them. Taking them out of it makes a folded text edit as short as it looks.
- **UI-8.9** On a phone there is no Tab or Alt. The bar gives the edits that need them a button, where a thumb is.

## §9 This device

- **UI-9.1** Where the app places a `core:ui-storage` (`dataset.md` DS-23.31), a core UI shows what the app keeps on
  this device: the space it takes, in B, KB, MB or GB, smaller than the text around it, and, while the browser may
  clear it to make room, `may be cleared` in the warning color beside it (`app.md` APP-12.5). It is read, never
  clicked: the browser decides by itself whether to keep it. A core UI whose platform says neither shows nothing
  there.
- **UI-9.2** Where the app places a `core:ui-install` (`dataset.md` DS-23.31), a core UI whose platform can install the
  app, and where it is not installed yet, shows a small button reading `Install` that installs it, as `app.md`
  APP-12.7 says; where it cannot, or the app is installed, nothing.
- **UI-9.3** A `core:ui-location` that edits its field (`dataset.md` DS-21.28), where the core UI's platform can tell
  where the device is, offers **Use current location**: a button that asks the platform for the device's position,
  which asks the person first, and sets the field to it as a place written. Refused, or with no position found, it
  says so under the field, which keeps its value. It asks only when the person presses it.

### Rationale

- **UI-9.1** A person whose work lives on one device should see that it does, and that it is safe there, without
  looking for it.
- **UI-9.2** A button that can do nothing would only be a question; shown only where it installs, it is an answer.
- **UI-9.3** A place is often where one stands. Asking only on a press keeps where a person is theirs until they
  choose to give it.

