# claude-hud

Two mods for Claude Code.

## token-cost

An RPG-style status window above the prompt box:

- **Left:** a pixel critter that changes face while Claude works, what Claude is doing now (Editing auth.ts, Running npm…), the git branch (`*` when there are uncommitted changes), how many MCP servers are connected, the session's estimated cost and request count, and tokens in and out.
- **Right:** green-to-red bars for the context window and the 5-hour and 7-day rate-limit windows, with their reset times, and the cache hit rate.

`/token-cost` opens a pane with the details: tokens by kind and by model, and the cost of each recent request.

The cost is the same client-side estimate `/cost` shows. It is not the bill.

## pixel-stars

A dark-navy theme for the desktop and mobile apps, with a background of twinkling retro pixel stars and seven pixel shooting stars. Each shooting star's direction, angle, length, speed, color and timing is picked at random every session.

## Install

At the prompt of a terminal session:

```
/plugin install token-cost --marketplace Nizaki/claude-hud
/plugin install pixel-stars --marketplace Nizaki/claude-hud
```

Answer `y` to add the marketplace, then pick a scope.

From a shell:

```
claude plugin install token-cost --marketplace Nizaki/claude-hud
claude plugin install pixel-stars --marketplace Nizaki/claude-hud
```
