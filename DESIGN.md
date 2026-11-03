# Qwertyqas planning design

Reference: Taiga's official backlog and Kanban screenshots and taiga-front at
commit da8afa50b2a59c3aaec78854c0ae8145a16e6cd8.

The user requested Taiga's application layout, with the current Qwertyqas site's
colors and font. Use the existing project sidebar for planning navigation, Scrum/Kanban page headings,
compact alternating backlog rows, right-aligned status/points, sprint side panel,
aligned board columns and square cards. Keep Qwertyqas naming and native records.

Typography and colors inherit Qwertyqas's existing site theme. There is no separate
Ubuntu font, fixed light background or mint palette. Light/dark appearance follows
the site's existing semantic tokens. Taiga's source establishes the layout and
board densities: 292px comfortable columns and 232px compact columns.

Preserve keyboard movement as an alternative to drag/drop, 44px interactive targets,
visible focus and explicit loading, empty, permission, conflict and error states.
On narrow screens the project sidebar opens from the persistent header and closes
after choosing a destination. The sprint rail moves beneath the backlog. Board
columns scroll inside the board. ENERGY 1 / RHYTHM 1 / MOTION 1.

Added project tools share the native breadcrumb/header and sidebar toggle. Agile
views have direct sidebar links, stored in the URL for refresh and browser history.
Tabbed navigation retains a compact Agile view selector. Budget reports emphasize
planned, priced and remaining amounts, followed by their breakdown. Goals and costs
use underlined tabs. Creation and editing happen in native dialogs; overview screens
remain readable. Boards use horizontal groups, restrained surfaces and full-row links.
Typography remains Inter; neutral surfaces and the site's accent carry hierarchy.
