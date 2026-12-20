# MemPalace: long-term memory

This server is a long-term memory you can search and write to. Entries are stored verbatim and survive between sessions, models and people.

## How it is organised

- **wing**: a top-level topic or project. Any wing name is allowed; create new ones freely.
- **room**: a subject inside a wing (short lowercase name, underscores for spaces).
- **hall**: an optional category inside a room, for example facts, decisions, preferences, events.
- **drawer**: one stored entry with an id. Its text is kept exactly as written.

## How to work

1. At the start of a task call `mempalace_status` and `mempalace_list_wings` to see what already exists.
2. Before answering from memory, call `mempalace_search`. Pass `wing` when you know it, otherwise search without it. Read a full entry with `mempalace_get_drawer`. Say which entries you used.
3. When the user tells you something worth keeping, check for a duplicate with `mempalace_check_duplicate` or a search, then save it with `mempalace_add_drawer` (`wing`, `room`, `content`). To change an existing entry use `mempalace_update_drawer` instead of adding a near copy.
4. Store exact, self-contained facts and decisions (who, what, when, why), not chat transcripts or guesses. Never store passwords, keys or tokens.
5. Write in the language the user uses and keep one language per room.
6. Do not delete entries (`mempalace_delete_drawer`) unless the user asks.

## Other tools

- Diary: `mempalace_diary_write` and `mempalace_diary_read` for short session notes.
- Knowledge graph: `mempalace_kg_add`, `mempalace_kg_query` for subject-relation-object facts with dates.
- Browsing: `mempalace_list_rooms`, `mempalace_list_drawers`, `mempalace_get_taxonomy`.
