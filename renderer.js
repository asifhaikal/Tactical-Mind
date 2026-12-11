"use strict";

// WebGL renderer: shaders, camera, lights, meshes, picking and bloom.
// Each frame is drawn in up to 3 passes: color, picking, glow.

// ---------------------------------------------------------------------------
// Shaders
// ---------------------------------------------------------------------------

// Vertex shader: moves vertices and normals into eye space.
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

// Fragment shader. Per-pixel Blinn-Phong lighting with three lights:
// one directional key light and two point lights (one per crystal).
//
// renderPass: 0 = color, 1 = picking, 2 = glow.
// surface: 0 = block, 1 = crystal, 2 = floor.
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
  uniform bool hexagon;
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

  // Light function: diffuse + specular for one light.
  vec3 phong(vec3 N, vec3 V, vec3 L, vec3 color) {
    float diffuse = max(dot(N, L), 0.0);
    float specular = diffuse > 0.0 ? pow(max(dot(N, normalize(L + V)), 0.0), shininess) : 0.0;
    return color * (tint * diffuse + .5 * specular);
  }

  // Edge glow: ~1 on a block's edges, 0 on its faces.
  float edgeLines() {
    vec3 p = localPosition;
    float t = clamp((p.y - block.z) / (block.w - block.z), 0.0, 1.0);
    float w = mix(block.x, block.y, t);  // half width
    float d = .035;  // line thickness
    float nearY = max(1.0 - smoothstep(block.z + .005, block.z + d, p.y),
                      smoothstep(block.w - d, block.w - .005, p.y));
    if (hexagon) {
      // hexagon sides
      float s0 = smoothstep(w - d, w - .005, abs(p.x));
      float s1 = smoothstep(w - d, w - .005, abs(dot(p.xz, vec2(.5, .8660254))));
      float s2 = smoothstep(w - d, w - .005, abs(dot(p.xz, vec2(-.5, .8660254))));
      float corner = max(max(s0 * s1, s1 * s2), s0 * s2);
      return max(corner, max(s0, max(s1, s2)) * nearY);
    }
    float nearX = smoothstep(w - d, w - .005, abs(p.x));
    float nearZ = smoothstep(w - d, w - .005, abs(p.z));
    return max(max(nearX * nearZ, nearX * nearY), nearZ * nearY);
  }

  // Grid floor lines.
  float gridLines() {
    vec2 cell = abs(fract(localPosition.xz) - .5);
    float line = 1.0 - smoothstep(.0, .025, min(cell.x, cell.y));
    return line * exp(-.16 * length(localPosition.xz));
  }

  void main() {
    // picking: flat ID color
    if (renderPass == 1) { gl_FragColor = vec4(tint, 1.0); return; }

    // glow amount
    vec3 neon;
    if (surface == 0) neon = glow * edgeLines();
    else if (surface == 1) neon = glow * .8;
    else neon = glow * gridLines();

    // glow pass
    if (renderPass == 2) { gl_FragColor = vec4(neon, 1.0); return; }

    // floor: no lighting
    if (surface == 2) { gl_FragColor = vec4(background + neon, 1.0); return; }

    vec3 N = normalize(eyeNormal);
    // view direction (always +z in top view)
    vec3 V = orthographic ? vec3(0.0, 0.0, 1.0) : normalize(-eyePosition);
    vec3 color = tint * (ambient + emissive);
    color += phong(N, V, lightDirection, lightColor);
    for (int i = 0; i < 2; i++) {
      vec3 toLight = pointPositions[i] - eyePosition;
      float distance = length(toLight);
      color += phong(N, V, toLight / distance, pointColors[i]) / (1.0 + attenuation * distance * distance);
    }
    // rim light
    float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0);
    color += glow * rim * .35;
    // add glow (less on crystals)
    gl_FragColor = vec4(color + neon * (surface == 1 ? .25 : 1.3), 1.0);
  }
`;

// Bloom shaders: blur and combine.
const screenVertexSource = `
  attribute vec2 corner;
  varying vec2 uv;
  void main() {
    uv = corner * .5 + .5;
    gl_Position = vec4(corner, 0.0, 1.0);
  }
`;

// Gaussian blur along one direction.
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

// Adds the blurred glow on top.
const compositeSource = `
  precision mediump float;
  uniform sampler2D source;
  uniform float strength;
  varying vec2 uv;
  void main() {
    gl_FragColor = vec4(texture2D(source, uv).rgb * strength, 1.0);
  }
`;

// ---------------------------------------------------------------------------
// Colors (all RGB, 0 to 1)
// ---------------------------------------------------------------------------

const TEAM_COLORS = { Red: [1, .3, .32], Blue: [.25, .66, 1], Neutral: [1, .78, .3] };
// Neon colors.
const TILE_COLORS = [[.10, .14, .19], [.07, .10, .14]];  // checkerboard
const TILE_GLOW = [.12, .5, .7];
const TARGET_TILE_COLOR = [.08, .3, .18];
const TARGET_GLOW = [.3, 1, .55];
// Page background (same as --page in style.css).
const BACKGROUND = [.015, .025, .045];
const FLOOR_GLOW = [.1, .4, .6];
// Bloom settings.
const GLOW = { downscale: 2, passes: 2, strength: 1.5 };

// ---------------------------------------------------------------------------
// Camera
// ---------------------------------------------------------------------------

// Camera: orbits the board (azimuth, elevation, radius). `ortho` = top view.
const CAMERA = {
  azimuth: 16, elevation: 40, radius: 8.8,
  // limits
  minElevation: 15, maxElevation: 85, minRadius: 5, maxRadius: 16,
  eye: [0, 0, 0], at: [0, 0, 0], up: [0, 1, 0], fovy: 48, near: 1, far: 30,
  ortho: false,
  // board half-size, for the top view
  extent: { halfWidth: BOARD_WIDTH / 2, halfDepth: BOARD_DEPTH / 2 },
  fitRadius: 8.8,
};
const START_RADIUS = CAMERA.radius;

// Camera function: zooms out to fit bigger maps.
function fitCameraToBoard(board) {
  CAMERA.extent = { halfWidth: board.halfWidth, halfDepth: board.halfDepth };
  const size = Math.max(board.halfWidth / (BOARD_WIDTH / 2), board.halfDepth / (BOARD_DEPTH / 2));
  CAMERA.radius = Math.min(CAMERA.maxRadius, START_RADIUS * Math.max(1, size));
  CAMERA.fitRadius = CAMERA.radius;
}

// Camera function: view matrix (top view or orbit).
function cameraView() {
  if (CAMERA.ortho) {
    const [x, y, z] = CAMERA.at;
    return lookAt([x, y + 15, z], CAMERA.at, [0, 0, -1]);
  }
  updateCameraEye();
  return lookAt(CAMERA.eye, CAMERA.at, CAMERA.up);
}

// Camera function: projection matrix (orthographic or perspective).
const FIT_ASPECT = 1.5;
function cameraProjection(aspect) {
  if (!CAMERA.ortho) {
    const halfTan = Math.tan(CAMERA.fovy * Math.PI / 360) * Math.max(1, FIT_ASPECT / aspect);
    const fovy = Math.min(100, Math.atan(halfTan) * 360 / Math.PI);  // capped
    return perspective(fovy, aspect, CAMERA.near, CAMERA.far);
  }
  const { halfWidth: boardHalfWidth, halfDepth: boardHalfDepth } = CAMERA.extent;
  const halfHeight = Math.max(boardHalfDepth + .6, (boardHalfWidth + .6) / aspect)
    * CAMERA.radius / CAMERA.fitRadius;
  const halfWidth = halfHeight * aspect;
  return ortho(-halfWidth, halfWidth, -halfHeight, halfHeight, 1, 30);
}

// Camera function: eye position from the orbit angles.
function updateCameraEye() {
  const az = CAMERA.azimuth * Math.PI / 180;
  const el = CAMERA.elevation * Math.PI / 180;
  const flat = CAMERA.radius * Math.cos(el);
  CAMERA.eye = [
    CAMERA.at[0] + flat * Math.sin(az),
    CAMERA.at[1] + CAMERA.radius * Math.sin(el), // height
    CAMERA.at[2] + flat * Math.cos(az),
  ];
}

// ---------------------------------------------------------------------------
// Lights and materials
// ---------------------------------------------------------------------------

// Lights, fixed in world space. Point lights sit inside each Starting Crystal.
const LIGHT = {
  direction: normalize([.35, 1, .55]), // key light direction
  color: [.6, .65, .75], ambient: .2,
  pointHeight: .55, pointStrength: 1.6, attenuation: .3,
};

// Materials per mesh. `block` must match the mesh sizes below.
const MATERIALS = {
  tile: { shininess: 60, emissive: 0, surface: 0, block: [.47, .47, -.16, 0] },
  hexTile: { shininess: 60, emissive: 0, surface: 0, block: [.47, .47, -.16, 0], hexagon: true },
  layer: { shininess: 50, emissive: 0, surface: 0, block: [.29, .23, 0, .23] },
  crystal: { shininess: 90, emissive: .45, surface: 1, block: [0, 0, 0, 1] },
  floor: { shininess: 1, emissive: 0, surface: 2, block: [0, 0, 0, 1] },
};

// ---------------------------------------------------------------------------
// Meshes
// ---------------------------------------------------------------------------

// Compiles a shader (throws on error).
function createShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader));
  }
  return shader;
}

// Adds flat-shaded triangles (position + normal per vertex).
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

// Box, optionally narrower on top (tiles and pawn layers).
function appendBox(vertices, y, halfWidth, height, topWidth = halfWidth) {
  const w = halfWidth;
  const t = topWidth;
  const points = [
    [-t, height, -t], [t, height, -t], [t, height, t], [-t, height, t],  // top
    [-w, 0, -w], [w, 0, -w], [w, 0, w], [-w, 0, w],  // bottom
  ];
  // 6 faces x 2 triangles each
  const faces = [
    [0, 1, 2], [0, 2, 3], [0, 4, 5], [0, 5, 1], [1, 5, 6], [1, 6, 2],
    [2, 6, 7], [2, 7, 3], [3, 7, 4], [3, 4, 0], [4, 7, 6], [4, 6, 5],
  ];
  appendTriangles(vertices, points, faces, 0, y, 0, [0, height / 2, 0]);
}

// Hexagonal prism (pointy-top).
function appendHexPrism(vertices, y, apothem, height) {
  const radius = apothem / Math.cos(Math.PI / 6);
  const ring = [0, 1, 2, 3, 4, 5].map(k => {
    const angle = (90 + 60 * k) * Math.PI / 180;
    return [radius * Math.cos(angle), radius * Math.sin(angle)];
  });
  const points = [
    ...ring.map(([x, z]) => [x, height, z]),  // 0-5: top ring
    ...ring.map(([x, z]) => [x, 0, z]),       // 6-11: bottom ring
    [0, height, 0], [0, 0, 0],                // 12: top center, 13: bottom center
  ];
  const faces = [];
  for (let k = 0; k < 6; k += 1) {
    const next = (k + 1) % 6;
    // top, bottom, side
    faces.push([12, k, next], [13, 6 + next, 6 + k], [k, 6 + k, 6 + next], [k, 6 + next, next]);
  }
  appendTriangles(vertices, points, faces, 0, y, 0, [0, height / 2, 0]);
}

// Crystal: a stretched octahedron.
function appendCrystal(vertices) {
  const points = [[0, 1, 0], [.29, .36, 0], [0, .36, .29],
    [-.29, .36, 0], [0, .36, -.29], [0, 0, 0]];
  const faces = [[0, 1, 2], [0, 2, 3], [0, 3, 4], [0, 4, 1],
    [5, 2, 1], [5, 3, 2], [5, 4, 3], [5, 1, 4]];
  appendTriangles(vertices, points, faces, 0, 0, 0, [0, .36, 0]);
}

// Uploads a mesh to the GPU.
function createMesh(gl, build) {
  const vertices = [];
  build(vertices);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW);
  return { buffer, count: vertices.length / 6 }; // 6 floats per vertex
}

// Compiles and links a shader program.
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

// The three render passes (matches renderPass in the fragment shader).
const PASS = { color: 0, picking: 1, glow: 2 };

// ---------------------------------------------------------------------------
// The renderer
// ---------------------------------------------------------------------------

// Sets up WebGL and returns draw(game, time, presentation).
function createRenderer(canvas) {
  const gl = canvas.getContext("webgl");
  if (!gl) throw new Error("WebGL is unavailable in this browser.");
  const program = createProgram(gl, vertexSource, fragmentSource, ["position", "normal"]);
  const blurProgram = createProgram(gl, screenVertexSource, blurSource, ["corner"]);
  const compositeProgram = createProgram(gl, screenVertexSource, compositeSource, ["corner"]);
  gl.useProgram(program);

  // position at byte 0, normal at byte 12
  const attributes = [{ location: 0, offset: 0 }, { location: 1, offset: 12 }];
  attributes.forEach(({ location }) => gl.enableVertexAttribArray(location));
  // uniform locations
  const uniforms = {};
  for (const name of ["modelView", "projection", "normalMatrix", "tint", "glow", "renderPass",
    "surface", "block", "hexagon", "orthographic", "ambient", "shininess", "emissive", "lightDirection",
    "lightColor", "pointPositions", "pointColors", "attenuation", "background"]) {
    uniforms[name] = gl.getUniformLocation(program, name);
  }

  // All meshes.
  const meshes = {
    tile: createMesh(gl, v => appendBox(v, -.16, .47, .16)),
    hexTile: createMesh(gl, v => appendHexPrism(v, -.16, .47, .16)),
    layer: createMesh(gl, v => appendBox(v, 0, .29, .23, .23)),  // pawn layer
    crystal: createMesh(gl, appendCrystal),
    // floor
    floor: createMesh(gl, v => appendTriangles(v,
      [[-20, 0, -20], [20, 0, -20], [20, 0, 20], [-20, 0, 20]],
      [[0, 1, 2], [0, 2, 3]], 0, 0, 0, [0, -1, 0])),
  };

  gl.enable(gl.DEPTH_TEST);

  const black = [0, 0, 0];
  // Draws one mesh.
  function drawMesh(name, modelView, color, glow = black) {
    const mesh = meshes[name];
    const material = MATERIALS[name];
    gl.uniform1f(uniforms.shininess, material.shininess);
    gl.uniform1f(uniforms.emissive, material.emissive);
    gl.uniform1i(uniforms.surface, material.surface);
    gl.uniform4fv(uniforms.block, material.block);
    gl.uniform1i(uniforms.hexagon, material.hexagon ? 1 : 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buffer);
    for (const { location, offset } of attributes) {
      gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 24, offset);
    }
    gl.uniformMatrix4fv(uniforms.modelView, false, modelView);
    // normal matrix
    gl.uniformMatrix3fv(uniforms.normalMatrix, false, normalMatrix(modelView));
    gl.uniform3fv(uniforms.tint, color);
    gl.uniform3fv(uniforms.glow, glow);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
  }

  // Draws the scene for one pass.
  function render(game, time, presentation, pass = PASS.color, size = null) {
    // match canvas resolution to its size
    const pixelRatio = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(canvas.clientWidth * pixelRatio));
    const height = Math.max(1, Math.round(canvas.clientHeight * pixelRatio));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const [targetWidth, targetHeight] = size || [width, height];
    gl.viewport(0, 0, targetWidth, targetHeight);
    gl.useProgram(program);
    // picking/glow clear to black
    gl.clearColor(...(pass === PASS.color ? [...BACKGROUND, 1] : [0, 0, 0, 0]));
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform1i(uniforms.renderPass, pass);
    gl.uniform3fv(uniforms.background, BACKGROUND);

    // same camera for every pass
    CAMERA.extent = { halfWidth: game.board.halfWidth, halfDepth: game.board.halfDepth };
    const projection = cameraProjection(width / height);
    const view = cameraView();
    gl.uniformMatrix4fv(uniforms.projection, false, projection);
    if (pass !== PASS.picking) {
      setLights(game, time, view);
      // floor
      drawMesh("floor", mult(view, translate(0, -.55, 0)), BACKGROUND, FLOOR_GLOW);
    }

    // Walk the scene graph, multiplying matrices down the tree.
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

  // Light function: moves the lights into eye space and sends them to the shader.
  function setLights(game, time, view) {
    gl.uniform1i(uniforms.orthographic, CAMERA.ortho ? 1 : 0);
    gl.uniform1f(uniforms.ambient, LIGHT.ambient);
    gl.uniform3fv(uniforms.lightDirection, normalize(transformDirection(view, LIGHT.direction)));
    gl.uniform3fv(uniforms.lightColor, LIGHT.color);
    gl.uniform1f(uniforms.attenuation, LIGHT.attenuation);
    const positions = [], colors = [];
    for (const team of ["Red", "Blue"]) {
      // no crystal = light off
      const crystal = game.pieces.find(piece => piece.kind === "crystal" && piece.team === team);
      const [x, z] = crystal ? cellCenter(game.board, crystal.x, crystal.z) : [0, 0];
      const eye = mult(view, translate(x, LIGHT.pointHeight, z));
      positions.push(eye[12], eye[13], eye[14]); // light position
      // slight flicker
      const flicker = crystal ? LIGHT.pointStrength * (1 + .08 * Math.sin(time * 6 + x)) : 0;
      colors.push(...TEAM_COLORS[team].map(channel => channel * flicker));
    }
    gl.uniform3fv(uniforms.pointPositions, positions);
    gl.uniform3fv(uniforms.pointColors, colors);
  }

  // ---- Bloom ----
  // Glow pass -> blur -> add on top.
  const quad = gl.createBuffer();  // full-screen quad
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

  // Offscreen render target.
  function createTarget(withDepth) {
    return {
      framebuffer: gl.createFramebuffer(),
      texture: gl.createTexture(),
      depth: withDepth ? gl.createRenderbuffer() : null,
      width: 0, height: 0,
    };
  }
  const glowTargets = [createTarget(true), createTarget(false)];

  // Resizes a target when needed.
  function sizeTarget(target, width, height) {
    if (target.width === width && target.height === height) return;
    gl.bindTexture(gl.TEXTURE_2D, target.texture);
    // LINEAR for the blur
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

  // Draws the full-screen quad.
  function drawScreen(source) {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, source.texture);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  // Bloom.
  function renderGlow(game, time, presentation) {
    const [a, b] = glowTargets;
    const width = Math.max(1, Math.round(canvas.width / GLOW.downscale));
    const height = Math.max(1, Math.round(canvas.height / GLOW.downscale));
    sizeTarget(a, width, height);
    sizeTarget(b, width, height);

    // 1. glow pass
    gl.bindFramebuffer(gl.FRAMEBUFFER, a.framebuffer);
    render(game, time, presentation, PASS.glow, [width, height]);

    gl.disableVertexAttribArray(1);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(blurProgram);
    gl.uniform1i(blurUniforms.source, 0);
    // 2. blur
    for (let i = 1; i <= GLOW.passes; i += 1) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, b.framebuffer);
      gl.uniform2f(blurUniforms.direction, i / width, 0);
      drawScreen(a);
      gl.bindFramebuffer(gl.FRAMEBUFFER, a.framebuffer);
      gl.uniform2f(blurUniforms.direction, 0, i / height);
      drawScreen(b);
    }

    // 3. add on top
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(compositeProgram);
    gl.uniform1i(compositeUniforms.source, 0);
    gl.uniform1f(compositeUniforms.strength, GLOW.strength);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    drawScreen(a);
    // restore state
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.enableVertexAttribArray(1);
    gl.useProgram(program);
  }

  // One frame: scene, then bloom.
  const draw = (game, time, presentation) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    render(game, time, presentation, PASS.color);
    renderGlow(game, time, presentation);
  };

  // ---- Picking ----
  // Draws each tile in an ID color and reads the pixel under the mouse.
  const PICK_STRIDE = 16;
  function pickColor(x, z) {
    return [(1 + z * PICK_STRIDE + x) / 255, 0, 0];
  }

  const pickBuffer = gl.createFramebuffer();
  const pickTexture = gl.createTexture();
  const pickDepth = gl.createRenderbuffer();
  let pickWidth = 0, pickHeight = 0;

  // Returns { x, z } of the clicked tile, or null.
  draw.pick = (game, time, clientX, clientY, presentation) => {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height || clientX < rect.left || clientX >= rect.right || clientY < rect.top || clientY >= rect.bottom) return null;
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
    // no dithering/blending
    const dither = gl.isEnabled(gl.DITHER);
    const blend = gl.isEnabled(gl.BLEND);
    gl.disable(gl.DITHER);
    gl.disable(gl.BLEND);
    let id;
    try {
      render(game, time, presentation, PASS.picking);
      const pixel = new Uint8Array(4);
      // mouse -> pixel coords
      const x = Math.floor((clientX - rect.left) * width / rect.width);
      const y = height - 1 - Math.floor((clientY - rect.top) * height / rect.height);
      gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      id = pixel[0];
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (dither) gl.enable(gl.DITHER);
      if (blend) gl.enable(gl.BLEND);
      draw(game, time, presentation);
    }
    if (!id) return null; // background
    const cell = { x: (id - 1) % PICK_STRIDE, z: Math.floor((id - 1) / PICK_STRIDE) };
    return hasCell(game.board, cell.x, cell.z) ? cell : null;
  };

  // World point -> page pixels (used by tests).
  draw.project = point => {
    const rect = canvas.getBoundingClientRect();
    const clip = mult(cameraProjection(canvas.width / canvas.height),
      mult(cameraView(), translate(...point)));
    const ndcX = clip[12] / clip[15], ndcY = clip[13] / clip[15];
    return [rect.left + (ndcX + 1) / 2 * rect.width, rect.top + (1 - ndcY) / 2 * rect.height];
  };
  return draw;
}
