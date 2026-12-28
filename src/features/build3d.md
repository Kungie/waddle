# The .3d.json format

One JSON file is one model. Lengths are millimetres, angles are degrees. X goes right, Y goes back, Z goes up, and the ground is z = 0. Write it with `write`, change it with `edit`, then run `check`.

```json
{
  "name": "Phone stand",
  "sizes": {
    "width": { "value": 80, "min": 60, "max": 120, "label": "Width" },
    "wall": { "value": 6, "min": 3, "max": 10, "label": "Wall" },
    "lip": "wall * 2"
  },
  "parts": [
    {
      "name": "Stand", "material": "PLA", "made": "print", "note": "Holds the phone at 15 degrees",
      "at": [0, 0, 2],
      "shape": [
        { "add": "box", "name": "Foot", "size": ["width", 90, "wall"], "round": 10, "soft": [0, 1.5] },
        { "add": "box", "name": "Back", "size": ["width - 20", "wall", 100], "at": [0, 20, 1], "turn": [-15, 0, 0], "soft": [0, 2] },
        { "add": "box", "name": "Lip", "size": ["width - 20", "wall", "lip"], "at": [0, -12, 0], "soft": [0, 1] },
        { "cut": "cylinder", "name": "Cable hole", "d": 14, "h": 30, "at": [0, 0, 0] }
      ]
    },
    {
      "name": "Pads", "material": "TPU", "made": "print", "note": "Keep it from sliding",
      "at": ["width / 2 - 12", 33, 0], "mirror": ["x", "y"],
      "shape": [{ "add": "cylinder", "d": 12, "h": 2, "bevel": [0.5, 0] }]
    }
  ]
}
```

## Sizes

The user gets a slider for every size that is an object, so make the main ones that way, with a `label` in the user's language and limits between which the model still works. A size may also be a number or a sum. Every number in a part may be a sum of sizes: `+ - * / ( )`, `min max abs sqrt round floor ceil sin cos tan pi`.

## Parts

`name` (each its own), `shape`, and if it helps `material`, `made`, `note`, `color` ("#rrggbb"), `at`, `turn`, `mirror`, `repeat`, `off`.

- One part is one piece as it is made or bought. Things glued or printed together are one part with several steps.
- `material` gives the weight: PLA, PETG, ABS, ASA, Nylon, TPU, Resin, Acrylic, Polycarbonate, Rubber, Steel, Stainless steel, Aluminium, Brass, Copper, Titanium, Oak, Beech, Walnut, Pine, Plywood, MDF, Cardboard, Glass, Ceramic, Concrete, or `{ "name": "Cork", "density": 0.2 }` in g/cm³.
- `made` is one or two words, such as print, mill, laser, saw, bought. `note` is one sentence on what the part is for.
- Leave `color` out unless the user names one or the real thing has one. Parts without it are told apart by greys.

## Steps

`shape` is a list of steps, done in order. Each one is `"add"`, `"cut"` or `"keep"` (only what both have) with a shape:

| Shape | Needs | May have |
|---|---|---|
| box | size [x, y, z] | round (upright corners), soft, bevel, taper |
| cylinder | d, h | top (another diameter up there, 0 for a cone), soft, bevel |
| tube | d, inner, h | |
| ball | d, one number or [x, y, z] | |
| ring | d (to the middle of the ring), thick | |
| plate | points [[x, y], …], h | round (one radius, or one for each corner), soft, bevel, taper |
| lathe | points [[distance from the axis, z], …], a closed outline | round |
| pipe | path [[x, y, z], …], d | bend (radius of the corners), inner |

- Every shape stands on z = 0 around the middle of x and y. Only the ball is around the middle in height too. `plate`, `lathe` and `pipe` are where their points are.
- `soft` rounds the lower and upper edge, `bevel` cuts them off: one number, or [lower, upper]. `taper` is how large the top is as a share of the bottom.
- `at` [x, y, z] moves, `turn` [x, y, z] turns about each axis first. `axis` "x" or "y" lays a shape down, so that it goes from 0 along that axis.
- `mirror` "x" adds the same on the other side of x = 0; ["x", "y"] makes four.
- `repeat` { "n": 5, "step": [20, 0, 0] } makes a row, { "n": 6, "around": "z" } a circle around the origin, with `angle` for a part of one.
- `name` says what a step is for, "off": true leaves it out.

## So that it works

- A cut may end flush with the part or go beyond it. Shapes of one part that belong together overlap or share a face, they never touch only in a line or a point.
- Parts that touch share a face. Parts that go into each other need room: 0.2 mm on each side for a tight fit in a print, 0.3 to 0.4 mm for something that moves. `check` names parts that are in each other or that touch nothing.
- For a print: a flat face down, walls of 1.2 mm or more, overhangs up to 45 degrees. A thread is a hole for a screw or an insert.
- Design it the way a good real one is made: edges soft where hands go, holes for the cable, ribs where it bends, feet where it stands. Not a pile of plain boxes.
- Look at the picture of every check. Fix what looks wrong before you answer. Say which sizes you guessed. Nothing here tests strength, so never say that something will hold.
- Not for weapons, parts or accessories of weapons, or copies of them, whatever they are called.
