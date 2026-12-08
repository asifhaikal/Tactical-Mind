"use strict";

// Fragment-level Phong shading (Blinn half-vector form). The vertex shader only
// moves the position and normal into eye space; the fragment shader lights
// every pixel. All light positions and directions are passed in eye space.
const vertexSource = `
  attribute vec3 position;
  attribute vec3 normal;
  uniform mat4 modelView;
  uniform mat4 projection;
  uniform mat3 normalMatrix;
  varying vec3 eyePosition;
  varying vec3 eyeNormal;

  void main() {
    vec4 p = modelView * vec4(position, 1.0);
    eyePosition = p.xyz;
    eyeNormal = normalMatrix * normal;
    gl_Position = projection * p;
  }
`;

// One white directional key light plus two colored point lights that sit
// inside the Red and Blue Starting Crystals. Point lights fade with
// 1 / (1 + k·d²) so each one mostly lights its own side of the board.
const fragmentSource = `
  precision mediump float;
  varying vec3 eyePosition;
  varying vec3 eyeNormal;
  uniform vec3 tint;
  uniform bool picking;
  uniform bool orthographic;
  uniform float ambient;
  uniform float shininess;
  uniform float emissive;
  uniform vec3 lightDirection;
  uniform vec3 lightColor;
  uniform vec3 pointPositions[2];
  uniform vec3 pointColors[2];
  uniform float attenuation;

  // Diffuse + specular from one light; L points from the surface to the light.
  vec3 phong(vec3 N, vec3 V, vec3 L, vec3 color) {
    float diffuse = max(dot(N, L), 0.0);
    float specular = diffuse > 0.0 ? pow(max(dot(N, normalize(L + V)), 0.0), shininess) : 0.0;
    return color * (tint * diffuse + .5 * specular);
  }

  void main() {
    // The picking pass needs the exact ID color, so it skips lighting.
    if (picking) { gl_FragColor = vec4(tint, 1.0); return; }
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
    gl_FragColor = vec4(color, 1.0);
  }
`;

const TEAM_COLORS = { Red: [.96, .33, .30], Blue: [.27, .64, 1], Neutral: [1, .77, .29] };
const TILE_COLORS = [[.43, .54, .62], [.29, .38, .45]];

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
  direction: normalize([.35, 1, .55]), color: [.78, .8, .85], ambient: .22,
  pointHeight: .55, pointStrength: 1.6, attenuation: .3,
};

// Shininess per mesh: matte tiles, satin pawns, glassy crystals.
const MATERIALS = {
  tile: { shininess: 16, emissive: 0 },
  layer: { shininess: 40, emissive: 0 },
  crystal: { shininess: 90, emissive: .35 },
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

function createRenderer(canvas) {
  const gl = canvas.getContext("webgl");
  if (!gl) throw new Error("WebGL is unavailable in this browser.");
  const program = gl.createProgram();
  gl.attachShader(program, createShader(gl, gl.VERTEX_SHADER, vertexSource));
  gl.attachShader(program, createShader(gl, gl.FRAGMENT_SHADER, fragmentSource));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program));
  }
  gl.useProgram(program);

  const attributes = [["position", 0], ["normal", 12]].map(([name, offset]) => {
    const location = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(location);
    return { location, offset };
  });
  const uniforms = {
    modelView: gl.getUniformLocation(program, "modelView"),
    projection: gl.getUniformLocation(program, "projection"),
    normalMatrix: gl.getUniformLocation(program, "normalMatrix"),
    tint: gl.getUniformLocation(program, "tint"),
    picking: gl.getUniformLocation(program, "picking"),
    orthographic: gl.getUniformLocation(program, "orthographic"),
    ambient: gl.getUniformLocation(program, "ambient"),
    shininess: gl.getUniformLocation(program, "shininess"),
    emissive: gl.getUniformLocation(program, "emissive"),
    lightDirection: gl.getUniformLocation(program, "lightDirection"),
    lightColor: gl.getUniformLocation(program, "lightColor"),
    pointPositions: gl.getUniformLocation(program, "pointPositions"),
    pointColors: gl.getUniformLocation(program, "pointColors"),
    attenuation: gl.getUniformLocation(program, "attenuation"),
  };

  const meshes = {
    tile: createMesh(gl, v => appendBox(v, -.16, .47, .16)),
    layer: createMesh(gl, v => appendBox(v, 0, .29, .23, .23)),
    crystal: createMesh(gl, appendCrystal),
  };

  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(.10, .145, .19, 1);

  function drawMesh(name, modelView, color) {
    const mesh = meshes[name];
    gl.uniform1f(uniforms.shininess, MATERIALS[name].shininess);
    gl.uniform1f(uniforms.emissive, MATERIALS[name].emissive);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buffer);
    for (const { location, offset } of attributes) {
      gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 24, offset);
    }
    gl.uniformMatrix4fv(uniforms.modelView, false, modelView);
    // Inverse transpose keeps normals correct under the pawns' non-uniform scale.
    gl.uniformMatrix3fv(uniforms.normalMatrix, false, normalMatrix(modelView));
    gl.uniform3fv(uniforms.tint, color);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
  }

  // time is in seconds; it drives the crystal spin and the active team's hover.
  function render(game, time, presentation, picking = false) {
    const pixelRatio = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(canvas.clientWidth * pixelRatio));
    const height = Math.max(1, Math.round(canvas.clientHeight * pixelRatio));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    gl.viewport(0, 0, width, height);
    gl.clearColor(...(picking ? [0, 0, 0, 0] : [.10, .145, .19, 1]));
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform1i(uniforms.picking, picking ? 1 : 0);

    // Both passes use the same camera, so a pick always matches what is on screen.
    const projection = cameraProjection(width / height);
    const view = cameraView();
    gl.uniformMatrix4fv(uniforms.projection, false, projection);
    if (!picking) setLights(game, time, view);

    // Both passes walk the same hierarchy: Board → Tile → Pawn → Level layers,
    // and Tile → Crystal. Children inherit their tile's ID color, so clicking
    // any layer of a pawn (or its crystal) picks the tile underneath it.
    const scene = buildBoardScene(game, time, presentation);
    function visit(node, parentModelView, inheritedId) {
      const modelView = mult(parentModelView, node.transform);
      const id = node.cell ? pickColor(node.cell.x, node.cell.z) : inheritedId;
      if (node.mesh) drawMesh(node.mesh, modelView, picking ? id : node.color);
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

  const draw = (game, time, presentation) => render(game, time, presentation);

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
      render(game, time, presentation, true);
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
