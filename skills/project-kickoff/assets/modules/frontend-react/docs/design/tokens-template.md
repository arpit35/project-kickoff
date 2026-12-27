# Tokens of [[FILL: the name of the chosen design]]

Move this file to `docs/design/<name>/tokens.md`, beside the design's `README.md`, fill it in, and delete this line. It and `frontend/src/index.css` change together: `frontend/tests/guards/tokens.test.ts`
reads both tables, compares every value, measures every pair, and says what differs. So keep the headings and the titles of the columns.

## Tokens

A column between the first and the last is a theme, titled with its selector in the stylesheet. With two themes there is a second one, `.dark`; an empty cell means that this theme does not set the token again.

| Token                                                   | `:root`                           | Used for                                                        |
| ------------------------------------------------------- | --------------------------------- | --------------------------------------------------------------- |
| `--background`                                          | [[FILL: `oklch(…)` or `#rrggbb`]] | the page, under everything                                      |
| `--radius`                                              | `0.5rem`                          | the corners; the smaller and larger ones are worked out from it |
| [[FILL: each other token of `:root` in the stylesheet]] |                                   |                                                                 |

## Pairs

Every pair that somebody has to tell apart. At least 4.5 for text, 3 for large text (24 px, or 19 px in bold), the edge of a control, the focus and signs that carry a meaning. Under each theme stands what was measured.

| Front                                                                                                            | Back           | Used for | At least | `:root`            |
| ---------------------------------------------------------------------------------------------------------------- | -------------- | -------- | -------- | ------------------ |
| `--foreground`                                                                                                   | `--background` | text     | 4.5      | [[FILL: measured]] |
| `--ring`                                                                                                         | `--background` | focus    | 3        | [[FILL: measured]] |
| [[FILL: each other `…foreground` on each surface it stands on, `--input`, and the text on a destructive button]] |                |          |          |                    |

## The rest

- **Type:** [[FILL: the faces and what each is for, the sizes with their line heights, the weights]]
- **Spacing, corners, shadows:** [[FILL: the steps in use, and where each corner and shadow belongs]]
- **Motion:** [[FILL: the durations and curves, and what moves]]
