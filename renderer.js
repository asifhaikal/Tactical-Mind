"use strict";

// Fragment-level Phong shading (Blinn half-vector form) with a neon edge glow.
// The vertex shader moves the position and normal into eye space for lighting,
// and also passes the untransformed (local) position and normal, which the
// fragment shader uses to find the edges of each block.
const vertexSource = `
  attribute vec3 position;
  attribute vec3 normal;
  uniform mat4 modelView;
  uniform mat4 projection;
  uniform mat3 normalMatrix;
  varying vec3 eyePosition;
  varying vec3 eyeNormal;
  varying vec3 localPosition;
  varying vec3 localNormal;

  void main() {
    vec4 p = modelView * vec4(position, 1.0);
    eyePosition = p.xyz;
    eyeNormal = normalMatrix * normal;
    localPosition = position;
    localNormal = normal;
    gl_Position = projection * p;
  }
`;

// One white directional key light plus two colored point lights that sit
// inside the Red and Blue Starting Crystals. Point lights fade with
// 1 / (1 + k·d²) so each one mostly lights its own side of the board.
//
// renderPass: 0 = visible color, 1 = picking IDs, 2 = glow only (bloom source).
// surface: 0 = block (tile or pawn layer, edges glow), 1 = crystal (whole
// surface glows), 2 = floor grid.
const fragmentSource = `
  precision mediump float;
  varying vec3 eyePosition;
  varying vec3 eyeNormal;
  varying vec3 localPosition;
  varying vec3 localNormal;
  uniform vec3 tint;
  uniform vec3 glow;
  uniform int renderPass;
  uniform int surface;
  uniform vec4 block;
  uniform bool orthographic;
  uniform float ambient;
  uniform float shininess;
  uniform float emissive;
  uniform vec3 lightDirection;
  uniform vec3 lightColor;
  uniform vec3 pointPositions[2];
  uniform vec3 pointColors[2];
  uniform float attenuation;
  uniform vec3 background;

  // Diffuse + specular from one light; L points from the surface to the light.
  vec3 phong(vec3 N, vec3 V, vec3 L, vec3 color) {
    float diffuse = max(dot(N, L), 0.0);
    float specular = diffuse > 0.0 ? pow(max(dot(N, normalize(L + V)), 0.0), shininess) : 0.0;
    return color * (tint * diffuse + .5 * specular);
  }

  // 1 on the edges of a block, 0 inside its faces. block = (half width at the
  // bottom, half width at the top, bottom y, top y) in local coordinates, so it
  // also works for the pawn layers, which narrow toward the top. A point is on
  // an edge when it is near two of the block's boundaries at once.
  float edgeLines() {
    vec3 p = localPosition;
    float t = clamp((p.y - block.z) / (block.w - block.z), 0.0, 1.0);
    float w = mix(block.x, block.y, t);
    float d = .035;
    float nearX = smoothstep(w - d, w - .005, abs(p.x));
    float nearZ = smoothstep(w - d, w - .005, abs(p.z));
    float nearY = max(1.0 - smoothstep(block.z + .005, block.z + d, p.y),
                      smoothstep(block.w - d, block.w - .005, p.y));
    return max(max(nearX * nearZ, nearX * nearY), nearZ * nearY);
  }

  // Tron-style floor: thin lines on the gaps between tiles (half-integer x and
  // z), fading out with distance from the board.
  float gridLines() {
    vec2 cell = abs(fract(localPosition.xz) - .5);
    float line = 1.0 - smoothstep(.0, .025, min(cell.x, cell.y));
    return line * exp(-.16 * length(localPosition.xz));
  }

  void main() {
    // The picking pass needs the exact ID color, so it skips lighting.
    if (renderPass == 1) { gl_FragColor = vec4(tint, 1.0); return; }

    // How much of this pixel glows, and in what color.
    vec3 neon;
    if (surface == 0) neon = glow * edgeLines();
    else if (surface == 1) neon = glow * .8;
    else neon = glow * gridLines();

    // Glow pass: only the glowing parts, everything else black (it still
    // writes depth, so a pawn in front hides the glow behind it).
    if (renderPass == 2) { gl_FragColor = vec4(neon, 1.0); return; }

    if (surface == 2) { gl_FragColor = vec4(background + neon, 1.0); return; }

    vec3 N = normalize(eyeNormal);
    // The eye is at the origin in eye space. With an orthographic camera every
    // view ray is parallel, so the direction to the viewer is always +z.
    vec3 V = orthographic ? vec3(0.0, 0.0, 1.0) : normalize(-eyePosition);
    vec3 color = tint * (ambient + emissive);
    color += phong(N, V, lightDirection, lightColor);
    for (int i = 0; i < 2; i++) {
      vec3 toLight = pointPositions[i] - eyePosition;
      float distance = length(toLight);
      color += phong(N, V, toLight / distance, pointColors[i]) / (1.0 + attenuation * distance * distance);
    }
    // Rim light: faces seen edge-on pick up the glow color, like lit glass.
    float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0);
    color += glow * rim * .35;
    // Crystals are already bright, so their own glow is added gently to keep
    // their color from burning out to white; the bloom still makes them shine.
    gl_FragColor = vec4(color + neon * (surface == 1 ? .25 : 1.3), 1.0);
  }
`;

// Full-screen passes for the bloom: a separable Gaussian blur and an additive
// composite of the blurred glow over the normal image.
const screenVertexSource = `
  attribute vec2 corner;
  varying vec2 uv;
  void main() {
    uv = corner * .5 + .5;
    gl_Position = vec4(corner, 0.0, 1.0);
  }
`;

// 9-tap Gaussian in 5 texture reads: each off-center read falls between two
// texels and linear filtering averages them with the right weights.
const blurSource = `
  precision mediump float;
  uniform sampler2D source;
  uniform vec2 direction;
  varying vec2 uv;
  void main() {
    vec3 c = texture2D(source, uv).rgb * .2270270;
    c += (texture2D(source, uv + direction * 1.3846154).rgb +
          texture2D(source, uv - direction * 1.3846154).rgb) * .3162162;
    c += (texture2D(source, uv + direction * 3.2307692).rgb +
          texture2D(source, uv - direction * 3.2307692).rgb) * .0702703;
    gl_FragColor = vec4(c, 1.0);
  }
`;

const compositeSource = `
  precision mediump float;
  uniform sampler2D source;
  uniform float strength;
  varying vec2 uv;
  void main() {
    gl_FragColor = vec4(texture2D(source, uv).rgb * strength, 1.0);
  }
`;

const TEAM_COLORS = { Red: [1, .3, .32], Blue: [.25, .66, 1], Neutral: [1, .78, .3] };
// Neon palette: near-black glassy tiles with cyan edges; legal targets glow green.
const TILE_COLORS = [[.10, .14, .19], [.07, .10, .14]];
const TILE_GLOW = [.12, .5, .7];
const TARGET_TILE_COLOR = [.08, .3, .18];
const TARGET_GLOW = [.3, 1, .55];
const BACKGROUND = [.015, .025, .045];
const FLOOR_GLOW = [.1, .4, .6];
// Bloom: the glow pass is drawn at 1 / GLOW.downscale of the canvas size, blurred
// `passes` times (each pass wider), then added on top with `strength`.
const GLOW = { downscale: 2, passes: 2, strength: 1.5 };

// Orbit camera. main.js changes azimuth / elevation (mouse drag) and radius
// (scroll wheel); CAMERA.eye is recomputed from them every frame. The start
// values put the eye where the old fixed camera was, above the front-right corner.
// When `ortho` is true the camera looks straight down with an orthographic
// projection (the O key / Top view button); zooming still uses `radius`.
const CAMERA = {
  azimuth: 16, elevation: 40, radius: 8.8,
  minElevation: 15, maxElevation: 85, minRadius: 5, maxRadius: 16,
  eye: [0, 0, 0], at: [0, 0, 0], up: [0, 1, 0], fovy: 48, near: 1, far: 30,
  ortho: false,
};
const START_RADIUS = CAMERA.radius;

// View matrix for the current mode. The top view looks down -y; its up
// vector is -z so the board keeps Red on the left and Blue on the right.
function cameraView() {
  if (CAMERA.ortho) {
    const [x, y, z] = CAMERA.at;
    return lookAt([x, y + 15, z], CAMERA.at, [0, 0, -1]);
  }
  updateCameraEye();
  return lookAt(CAMERA.eye, CAMERA.at, CAMERA.up);
}

// Projection for the current mode. The orthographic box is sized to fit the
// 7 × 5 board (plus a margin) at any aspect ratio, then scaled by the zoom.
function cameraProjection(aspect) {
  if (!CAMERA.ortho) return perspective(CAMERA.fovy, aspect, CAMERA.near, CAMERA.far);
  const halfHeight = Math.max(BOARD_DEPTH / 2 + .6, (BOARD_WIDTH / 2 + .6) / aspect)
    * CAMERA.radius / START_RADIUS;
  const halfWidth = halfHeight * aspect;
  return ortho(-halfWidth, halfWidth, -halfHeight, halfHeight, 1, 30);
}

// Spherical (azimuth, elevation, radius) around CAMERA.at -> eye position.
function updateCameraEye() {
  const az = CAMERA.azimuth * Math.PI / 180;
  const el = CAMERA.elevation * Math.PI / 180;
  const flat = CAMERA.radius * Math.cos(el);
  CAMERA.eye = [
    CAMERA.at[0] + flat * Math.sin(az),
    CAMERA.at[1] + CAMERA.radius * Math.sin(el),
    CAMERA.at[2] + flat * Math.cos(az),
  ];
}

// World-space direction toward the key light. It is fixed to the world, so the
// lit sides of the pieces stay the same while the camera orbits. The point
// lights sit .55 above each Starting Crystal's tile, inside the crystal.
const LIGHT = {
  direction: normalize([.35, 1, .55]), color: [.6, .65, .75], ambient: .2,
  pointHeight: .55, pointStrength: 1.6, attenuation: .3,
};

// Shininess per mesh: matte tiles, satin pawns, glassy crystals.
// surface and block feed the neon edge glow in the fragment shader (see edgeLines).
const MATERIALS = {
  tile: { shininess: 60, emissive: 0, surface: 0, block: [.47, .47, -.16, 0] },
  layer: { shininess: 50, emissive: 0, surface: 0, block: [.29, .23, 0, .23] },
  crystal: { shininess: 90, emissive: .45, surface: 1, block: [0, 0, 0, 1] },
  floor: { shininess: 1, emissive: 0, surface: 2, block: [0, 0, 0, 1] },
};

function createShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader));
  }
  return shader;
}

// Each vertex is a position plus the face normal (flat shading). The normal is
// the cross product of two edges, flipped if needed so it points away from the
// mesh's center; that way the face winding in the tables below does not matter.
function appendTriangles(vertices, points, faces, x, y, z, center) {
  for (const face of faces) {
    const [a, b, c] = face.map(vertex => points[vertex]);
    let n = normalize(cross(subtract(b, a), subtract(c, a)));
    const middle = [0, 1, 2].map(i => (a[i] + b[i] + c[i]) / 3);
    if (dot(n, subtract(middle, center)) < 0) n = [-n[0], -n[1], -n[2]];
    for (const [px, py, pz] of [a, b, c]) {
      vertices.push(x + px, y + py, z + pz, n[0], n[1], n[2]);
    }
  }
}

function appendBox(vertices, y, halfWidth, height, topWidth = halfWidth) {
  const w = halfWidth;
  const t = topWidth;
  const points = [
    [-t, height, -t], [t, height, -t], [t, height, t], [-t, height, t],
    [-w, 0, -w], [w, 0, -w], [w, 0, w], [-w, 0, w],
  ];
  const faces = [
    [0, 1, 2], [0, 2, 3], [0, 4, 5], [0, 5, 1], [1, 5, 6], [1, 6, 2],
    [2, 6, 7], [2, 7, 3], [3, 7, 4], [3, 4, 0], [4, 7, 6], [4, 6, 5],
  ];
  appendTriangles(vertices, points, faces, 0, y, 0, [0, height / 2, 0]);
}

function appendCrystal(vertices) {
  const points = [[0, 1, 0], [.29, .36, 0], [0, .36, .29],
    [-.29, .36, 0], [0, .36, -.29], [0, 0, 0]];
  const faces = [[0, 1, 2], [0, 2, 3], [0, 3, 4], [0, 4, 1],
    [5, 2, 1], [5, 3, 2], [5, 4, 3], [5, 1, 4]];
  appendTriangles(vertices, points, faces, 0, 0, 0, [0, .36, 0]);
}

// Meshes are built once in their own local (model) coordinates, centered on the origin.
function createMesh(gl, build) {
  const vertices = [];
  build(vertices);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW);
  return { buffer, count: vertices.length / 6 };
}

// Compiles and links one shader program. Attribute locations are fixed before
// linking (position 0, normal 1 / corner 0) so switching between the scene and
// the full-screen programs never leaves an attribute pointing at the wrong data.
function createProgram(gl, vertex, fragment, attributeNames) {
  const program = gl.createProgram();
  gl.attachShader(program, createShader(gl, gl.VERTEX_SHADER, vertex));
  gl.attachShader(program, createShader(gl, gl.FRAGMENT_SHADER, fragment));
  attributeNames.forEach((name, location) => gl.bindAttribLocation(program, location, name));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program));
  }
  return program;
}

// Render passes (the renderPass uniform in the fragment shader).
const PASS = { color: 0, picking: 1, glow: 2 };

function createRenderer(canvas) {
  const gl = canvas.getContext("webgl");
  if (!gl) throw new Error("WebGL is unavailable in this browser.");
  const program = createProgram(gl, vertexSource, fragmentSource, ["position", "normal"]);
  const blurProgram = createProgram(gl, screenVertexSource, blurSource, ["corner"]);
  const compositeProgram = createProgram(gl, screenVertexSource, compositeSource, ["corner"]);
  gl.useProgram(program);

  const attributes = [{ location: 0, offset: 0 }, { location: 1, offset: 12 }];
  attributes.forEach(({ location }) => gl.enableVertexAttribArray(location));
  const uniforms = {};
  for (const name of ["modelView", "projection", "normalMatrix", "tint", "glow", "renderPass",
    "surface", "block", "orthographic", "ambient", "shininess", "emissive", "lightDirection",
    "lightColor", "pointPositions", "pointColors", "attenuation", "background"]) {
    uniforms[name] = gl.getUniformLocation(program, name);
  }

  const meshes = {
    tile: createMesh(gl, v => appendBox(v, -.16, .47, .16)),
    layer: createMesh(gl, v => appendBox(v, 0, .29, .23, .23)),
    crystal: createMesh(gl, appendCrystal),
    // A large flat square under the board for the glowing grid floor.
    floor: createMesh(gl, v => appendTriangles(v,
      [[-20, 0, -20], [20, 0, -20], [20, 0, 20], [-20, 0, 20]],
      [[0, 1, 2], [0, 2, 3]], 0, 0, 0, [0, -1, 0])),
  };

  gl.enable(gl.DEPTH_TEST);

  const black = [0, 0, 0];
  function drawMesh(name, modelView, color, glow = black) {
    const mesh = meshes[name];
    const material = MATERIALS[name];
    gl.uniform1f(uniforms.shininess, material.shininess);
    gl.uniform1f(uniforms.emissive, material.emissive);
    gl.uniform1i(uniforms.surface, material.surface);
    gl.uniform4fv(uniforms.block, material.block);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buffer);
    for (const { location, offset } of attributes) {
      gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 24, offset);
    }
    gl.uniformMatrix4fv(uniforms.modelView, false, modelView);
    // Inverse transpose keeps normals correct under the pawns' non-uniform scale.
    gl.uniformMatrix3fv(uniforms.normalMatrix, false, normalMatrix(modelView));
    gl.uniform3fv(uniforms.tint, color);
    gl.uniform3fv(uniforms.glow, glow);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
  }

  // Draws the scene into whatever framebuffer is bound. pass is one of PASS;
  // size is the target's size in pixels (the canvas size when omitted). The
  // projection always uses the canvas aspect ratio, so every pass lines up.
  // time is in seconds; it drives the crystal spin and the active team's hover.
  function render(game, time, presentation, pass = PASS.color, size = null) {
    const pixelRatio = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(canvas.clientWidth * pixelRatio));
    const height = Math.max(1, Math.round(canvas.clientHeight * pixelRatio));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const [targetWidth, targetHeight] = size || [width, height];
    gl.viewport(0, 0, targetWidth, targetHeight);
    gl.useProgram(program);
    gl.clearColor(...(pass === PASS.color ? [...BACKGROUND, 1] : [0, 0, 0, 0]));
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform1i(uniforms.renderPass, pass);
    gl.uniform3fv(uniforms.background, BACKGROUND);

    // All passes use the same camera, so a pick always matches what is on screen.
    const projection = cameraProjection(width / height);
    const view = cameraView();
    gl.uniformMatrix4fv(uniforms.projection, false, projection);
    if (pass !== PASS.picking) {
      setLights(game, time, view);
      // The grid floor sits below the tiles; it is never pickable.
      drawMesh("floor", mult(view, translate(0, -.55, 0)), BACKGROUND, FLOOR_GLOW);
    }

    // Every pass walks the same hierarchy: Board → Tile → Pawn → Level layers,
    // and Tile → Crystal. Children inherit their tile's ID color, so clicking
    // any layer of a pawn (or its crystal) picks the tile underneath it.
    const scene = buildBoardScene(game, time, presentation);
    function visit(node, parentModelView, inheritedId) {
      const modelView = mult(parentModelView, node.transform);
      const id = node.cell ? pickColor(node.cell.x, node.cell.z) : inheritedId;
      if (node.mesh) {
        drawMesh(node.mesh, modelView, pass === PASS.picking ? id : node.color, node.glow);
      }
      for (const child of node.children) visit(child, modelView, id);
    }
    visit(scene, view, null);
  }

  // Lights are defined in world space and moved into eye space with the view
  // matrix, because the shader does all its lighting math in eye space.
  function setLights(game, time, view) {
    gl.uniform1i(uniforms.orthographic, CAMERA.ortho ? 1 : 0);
    gl.uniform1f(uniforms.ambient, LIGHT.ambient);
    gl.uniform3fv(uniforms.lightDirection, normalize(transformDirection(view, LIGHT.direction)));
    gl.uniform3fv(uniforms.lightColor, LIGHT.color);
    gl.uniform1f(uniforms.attenuation, LIGHT.attenuation);
    const positions = [], colors = [];
    for (const team of ["Red", "Blue"]) {
      // If a Starting Crystal is gone, its light goes out.
      const crystal = game.pieces.find(piece => piece.kind === "crystal" && piece.team === team);
      const x = crystal ? crystal.x - (BOARD_WIDTH - 1) / 2 : 0;
      const z = crystal ? crystal.z - (BOARD_DEPTH - 1) / 2 : 0;
      const eye = mult(view, translate(x, LIGHT.pointHeight, z));
      positions.push(eye[12], eye[13], eye[14]);
      const flicker = crystal ? LIGHT.pointStrength * (1 + .08 * Math.sin(time * 6 + x)) : 0;
      colors.push(...TEAM_COLORS[team].map(channel => channel * flicker));
    }
    gl.uniform3fv(uniforms.pointPositions, positions);
    gl.uniform3fv(uniforms.pointColors, colors);
  }

  // ---- Bloom ----
  // 1. Draw only the glowing parts (PASS.glow) into a small offscreen texture.
  // 2. Blur it horizontally then vertically (ping-pong between two textures).
  // 3. Add the blurred glow on top of the normal image with additive blending.
  // The normal image is drawn straight to the canvas, so it keeps antialiasing.
  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);
  const blurUniforms = {
    source: gl.getUniformLocation(blurProgram, "source"),
    direction: gl.getUniformLocation(blurProgram, "direction"),
  };
  const compositeUniforms = {
    source: gl.getUniformLocation(compositeProgram, "source"),
    strength: gl.getUniformLocation(compositeProgram, "strength"),
  };

  function createTarget(withDepth) {
    return {
      framebuffer: gl.createFramebuffer(),
      texture: gl.createTexture(),
      depth: withDepth ? gl.createRenderbuffer() : null,
      width: 0, height: 0,
    };
  }
  const glowTargets = [createTarget(true), createTarget(false)];

  function sizeTarget(target, width, height) {
    if (target.width === width && target.height === height) return;
    gl.bindTexture(gl.TEXTURE_2D, target.texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.texture, 0);
    if (target.depth) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, target.depth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, width, height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, target.depth);
    }
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      throw new Error("Could not create the glow framebuffer.");
    }
    target.width = width;
    target.height = height;
  }

  // Draws the full-screen quad with the current program, reading `source`.
  function drawScreen(source) {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, source.texture);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  function renderGlow(game, time, presentation) {
    const [a, b] = glowTargets;
    const width = Math.max(1, Math.round(canvas.width / GLOW.downscale));
    const height = Math.max(1, Math.round(canvas.height / GLOW.downscale));
    sizeTarget(a, width, height);
    sizeTarget(b, width, height);

    gl.bindFramebuffer(gl.FRAMEBUFFER, a.framebuffer);
    render(game, time, presentation, PASS.glow, [width, height]);

    // Full-screen passes use only attribute 0 and no depth test.
    gl.disableVertexAttribArray(1);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(blurProgram);
    gl.uniform1i(blurUniforms.source, 0);
    for (let i = 1; i <= GLOW.passes; i += 1) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, b.framebuffer);
      gl.uniform2f(blurUniforms.direction, i / width, 0);
      drawScreen(a);
      gl.bindFramebuffer(gl.FRAMEBUFFER, a.framebuffer);
      gl.uniform2f(blurUniforms.direction, 0, i / height);
      drawScreen(b);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(compositeProgram);
    gl.uniform1i(compositeUniforms.source, 0);
    gl.uniform1f(compositeUniforms.strength, GLOW.strength);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    drawScreen(a);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.enableVertexAttribArray(1);
    gl.useProgram(program);
  }

  const draw = (game, time, presentation) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    render(game, time, presentation, PASS.color);
    renderGlow(game, time, presentation);
  };

  // ID 0 is the background; board cells use IDs 1 through 35.
  function pickColor(x, z) {
    return [(1 + z * BOARD_WIDTH + x) / 255, 0, 0];
  }

  const pickBuffer = gl.createFramebuffer();
  const pickTexture = gl.createTexture();
  const pickDepth = gl.createRenderbuffer();
  let pickWidth = 0, pickHeight = 0;

  draw.pick = (game, time, clientX, clientY, presentation) => {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height || clientX < rect.left || clientX >= rect.right || clientY < rect.top || clientY >= rect.bottom) return null;
    // Keep the offscreen buffer exactly the same size as the visible canvas.
    const ratio = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
    const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
    gl.bindFramebuffer(gl.FRAMEBUFFER, pickBuffer);
    if (width !== pickWidth || height !== pickHeight) {
      gl.bindTexture(gl.TEXTURE_2D, pickTexture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindRenderbuffer(gl.RENDERBUFFER, pickDepth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, width, height);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, pickTexture, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, pickDepth);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        throw new Error("Could not create the picking framebuffer.");
      }
      pickWidth = width; pickHeight = height;
    }
    const dither = gl.isEnabled(gl.DITHER);
    const blend = gl.isEnabled(gl.BLEND);
    gl.disable(gl.DITHER);
    gl.disable(gl.BLEND);
    let id;
    try {
      render(game, time, presentation, PASS.picking);
      const pixel = new Uint8Array(4);
      const x = Math.floor((clientX - rect.left) * width / rect.width);
      const y = height - 1 - Math.floor((clientY - rect.top) * height / rect.height);
      gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      id = pixel[0];
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (dither) gl.enable(gl.DITHER);
      if (blend) gl.enable(gl.BLEND);
      draw(game, time, presentation); // Immediately restore normal colors after the ID pass.
    }
    return id > 0 && id <= BOARD_WIDTH * BOARD_DEPTH
      ? { x: (id - 1) % BOARD_WIDTH, z: Math.floor((id - 1) / BOARD_WIDTH) } : null;
  };

  // World point (board centered on the origin) -> client pixel coordinates,
  // using the same camera as both render passes. Used to test pick accuracy.
  draw.project = point => {
    const rect = canvas.getBoundingClientRect();
    const clip = mult(cameraProjection(canvas.width / canvas.height),
      mult(cameraView(), translate(...point)));
    const ndcX = clip[12] / clip[15], ndcY = clip[13] / clip[15];
    return [rect.left + (ndcX + 1) / 2 * rect.width, rect.top + (1 - ndcY) / 2 * rect.height];
  };
  return draw;
}
