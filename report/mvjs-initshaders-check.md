# MV.js and initShaders.js: what to check

Owner: Bakar · Status: **needs the assignment materials**. The course files are not in the repo, and the copies in `finished project/lib/` are stand-ins that say "replace with the course's version".

## Questions to answer from the assignment materials

1. Does the final project **require** the course's `MV.js` and `initShaders.js`, or only allow them?
2. If required, which version: the original `MV.js` or the newer `MVnew.js` (Angel and Shreiner, 8th edition)? They differ in how they type matrices.
3. Does the rubric mention shaders in `<script type="x-shader/...">` tags (the `initShaders(gl, "vertex-shader", "fragment-shader")` style), or loading shaders from files?
4. Can we use our own math as long as we write it ourselves? Our `matrix.js` was written by the team and is shorter than MV.js.

## What our code does today

- `matrix.js` stores 4 × 4 matrices as **column-major `Float32Array`s**, which go straight to `gl.uniformMatrix4fv(…, false, m)`. There is no `flatten()`.
- The shaders are JavaScript strings in `renderer.js`, compiled by our own `createShader`. They are not `<script>` tags and do not use `initShaders`.
- Functions: `identity`, `mult`, `translate`, `scale` (returns a matrix), `rotateY`, `lookAt`, `perspective`, `ortho`, `normalMatrix` (returns a 3 × 3 `Float32Array`), `transformDirection`, `subtract`, `dot`, `cross`, `normalize`.

## What breaks if the course MV.js is added as-is

Every file is a classic script, so **the file loaded last wins** for any shared global name. Twelve names collide: `mult`, `translate`, `scale`, `rotateY`, `lookAt`, `perspective`, `ortho`, `normalMatrix`, `subtract`, `dot`, `cross`, `normalize`.

- **Matrix layout.** MV.js matrices are arrays of row arrays, and `flatten()` transposes them before upload. Our code would send them unflattened, and WebGL would reject them or read them transposed.
- **`scale`.** In the course MV.js, `scale(s, v)` scales a **vector**. The matrix version is `scalem(x, y, z)`. Our `scene.js` calls `scale(x, y, z)` for pawn growth and layer widths.
- **`normalMatrix(m, true)`.** It takes a flag and returns a nested `mat3`, which needs `flatten()` before `gl.uniformMatrix3fv`.
- **`normalize`.** It takes an optional `excludeLastComponent` argument. Our calls would still work.

## If the course files are required: migration steps (about 40 lines)

1. Add `<script src="MV.js">` and `<script src="initShaders.js">` to `index.html` and remove `matrix.js`.
2. Move `vertexSource` and `fragmentSource` into `<script type="x-shader/x-vertex" id="vertex-shader">` and `<script type="x-shader/x-fragment" id="fragment-shader">` tags. Build the program with `initShaders(gl, "vertex-shader", "fragment-shader")`.
3. Wrap every uniform matrix upload in `flatten(…)`: `modelView`, `projection`, and `normalMatrix(modelView, true)`.
4. In `scene.js`, change `scale(x, y, z)` to `scalem(x, y, z)`.
5. Our code reads matrix elements by index in two places: the point-light position in `setLights` (`eye[12..14]`) and `draw.project` (`clip[12]`, `clip[13]`, `clip[15]`). Replace both with `mult(matrix, vec4(x, y, z, 1))`.
6. `transformDirection(view, d)` becomes `mult(view, vec4(d[0], d[1], d[2], 0))`, keeping the first three components.
7. Rerun the pick-accuracy test and compare screenshots before and after.

## If they are not required

Keep `matrix.js`. Say in the report that we wrote our own small matrix library with MV.js-style names, and point to `lookAt`, `perspective`, `ortho` and `normalMatrix` in `matrix.js` for each requirement.
