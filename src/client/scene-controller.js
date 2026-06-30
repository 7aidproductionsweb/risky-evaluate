import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

import { createIdleAudioProfile } from "../shared/call-state.js";

const ORB_VISUAL_SCALE = 0.75;
const INTRO_CUBE_SCALE = 0.5625;
const TRANSITION_MODEL_URL = "/models/zouti-transition.glb";

// Orb "star birth" reveal after the robot leaves the scene.
const APP_REVEAL_BREATH = 1.0; // calm beat with an empty stage
const APP_REVEAL_EMERGE = 1.8; // orb grows from a spark to full size
const APP_REVEAL_DURATION = APP_REVEAL_BREATH + APP_REVEAL_EMERGE;

const ROBOT_SCALE = 0.4;
const ROBOT_OFFSCREEN_X = 4.2;
const ROBOT_PUSH_STANDBY_X = 0.95;
const ROBOT_CUBE_CONTACT_X = 0.62;
const ROBOT_WINDUP_X = 1.25;
const SCENE_EXIT_X = -4.6;

// Robot heading (rotation.y) when it should look straight at the camera.
// The model's "front" is not perfectly aligned with +Z at y=0, so the gaze
// drifted to the left; bias it slightly right with this offset. Tune freely.
const ROBOT_FACE_CUBE_Y = -Math.PI / 2;
const ROBOT_FACE_CAMERA_Y = 0.18; // 0 = naive +Z; positive nudges the gaze right

// Scripted choreography for the static robot .glb (no embedded clips).
// Phases run sequentially; t is the cumulative elapsed time inside transition3d.
const ROBOT_CHOREOGRAPHY = [
  { name: "enter", duration: 1.6 },
  { name: "faceCamera", duration: 0.9 },
  { name: "spin", duration: 1.2 },
  { name: "approach", duration: 1.1 },
  { name: "lastLook", duration: 0.7 },
  { name: "turnBack", duration: 0.5 },
  { name: "windup", duration: 0.6 },
  { name: "push", duration: 1.4 },
];
const ROBOT_CHOREOGRAPHY_DURATION = ROBOT_CHOREOGRAPHY.reduce(
  (total, phase) => total + phase.duration,
  0,
);

function easeInOut(value) {
  const clamped = Math.min(1, Math.max(0, value));
  return clamped < 0.5 ? 4 * clamped ** 3 : 1 - ((-2 * clamped + 2) ** 3) / 2;
}

export function getRobotChoreographyPhase(elapsed) {
  let cursor = 0;
  for (const phase of ROBOT_CHOREOGRAPHY) {
    if (elapsed <= cursor + phase.duration) {
      return { name: phase.name, progress: (elapsed - cursor) / phase.duration };
    }
    cursor += phase.duration;
  }
  return { name: "done", progress: 1 };
}

// Elastic "pop" easing: overshoots slightly then settles, like a star snapping into being.
function easeOutBack(value) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const x = Math.min(1, Math.max(0, value));
  return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2;
}

// Returns the reveal phase + a 0..1 scalar describing how "born" the orb is.
export function getAppRevealState(elapsed, { breath = APP_REVEAL_BREATH, emerge = APP_REVEAL_EMERGE } = {}) {
  if (elapsed < breath) {
    return { phase: "breath", birth: 0, done: false };
  }
  const emergeProgress = (elapsed - breath) / emerge;
  if (emergeProgress < 1) {
    return { phase: "emerge", birth: emergeProgress, done: false };
  }
  return { phase: "done", birth: 1, done: true };
}

export function restoreOrbBaseGeometry(positionArray, basePositionArray) {
  positionArray.set(basePositionArray);
}

export function getMeshBaseOpacity(mesh) {
  const resolvedOpacity = mesh.userData.baseOpacity ?? mesh.material.opacity ?? 1;
  mesh.userData.baseOpacity = resolvedOpacity;
  return resolvedOpacity;
}

export function getNextSceneStageAfterIntro() {
  return "cta";
}

export function shouldEnterAppAfterTransitionAsset({ loadFailed, hasAnimations, animationFinished }) {
  if (loadFailed) {
    return true;
  }

  if (!hasAnimations) {
    return true;
  }

  return animationFinished;
}

export function createSceneController({
  canvas,
  introTitleTop,
  introTitleBottom,
  ctaLayer,
  ctaButton,
  appPage,
  micButton,
  statusAnnouncer,
  errorBox,
  readLiveAudioProfile,
}) {
  const introTurns = [
    { axis: new THREE.Vector3(0, 1, 0), angle: Math.PI / 2, duration: 0.84 },
    { axis: new THREE.Vector3(1, 0, 0), angle: -Math.PI / 2, duration: 0.9 },
    { axis: new THREE.Vector3(0, 1, 0), angle: -Math.PI / 2, duration: 0.86 },
    { axis: new THREE.Vector3(1, 0, 0), angle: Math.PI / 2, duration: 0.84 },
    { axis: new THREE.Vector3(0, 1, 0), angle: Math.PI / 2, duration: 0.74 },
  ];

  const stateLabels = {
    idle: "INACTIF",
    listening: "ECOUTE",
    thinking: "REFLEXION",
    speaking: "PAROLE",
    error: "ERREUR",
  };

  let scene;
  let camera;
  let renderer;
  let transitionLoader;
  let cubeMesh;
  let orbGroup;
  let outerOrb;
  let innerOrb;
  let haloOrb;
  let basePositions;
  let stage = "intro";
  let introCompleted = false;
  let currentVisualState = "idle";
  let orbGeometryRestoredForIdle = false;
  let transitionRoot = null;
  let transitionMixer = null;
  let transitionFallbackTimeout = null;
  let lastElapsed = 0;
  let robotChoreographyElapsed = 0;
  let robotChoreographyActive = false;
  let cubeBaseX = 0;
  let appRevealElapsed = 0;

  const transitionState = {
    isLoading: false,
    loadFailed: false,
    hasAnimations: false,
    animationFinished: false,
  };

  const clock = new THREE.Clock();
  const introBaseQuaternion = new THREE.Quaternion();
  const introFinalQuaternion = new THREE.Quaternion();
  const introSequence = [];
  let introMotionDuration = 0;

  function showError(message) {
    errorBox.textContent = message;
    errorBox.classList.add("visible");
  }

  function clearError() {
    errorBox.textContent = "";
    errorBox.classList.remove("visible");
  }

  function setStatus(state, message) {
    currentVisualState = state;
    statusAnnouncer.textContent = message || stateLabels[state] || stateLabels.idle;
    micButton.classList.remove("idle", "listening", "thinking", "speaking", "error");
    micButton.classList.add(state);
  }

  function buildScene() {
    scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x02050c, 0.11);

    camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 100);
    camera.position.set(0, 0, 4.2);

    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x02050c, 1);
    transitionLoader = new GLTFLoader();

    const ambient = new THREE.AmbientLight(0xffffff, 0.88);
    const keyLight = new THREE.DirectionalLight(0xb9d9ff, 1.28);
    keyLight.position.set(2.3, 1.7, 2.8);
    const fillLight = new THREE.PointLight(0x80b9ff, 0.7, 10);
    fillLight.position.set(-1.6, -1.2, 2.2);
    const rimLight = new THREE.DirectionalLight(0x6f86ff, 0.34);
    rimLight.position.set(-2.2, 1.1, -1.4);
    scene.add(ambient, keyLight, fillLight, rimLight);

    buildIntroCube();
    buildMicSphere();
    setupIntroRotations();
    ctaButton.addEventListener("click", onCtaClick);

    window.addEventListener("resize", onResize);
  }

  function buildIntroCube() {
    const geometry = new THREE.BoxGeometry(0.53, 0.53, 0.53, 1, 1, 1);
    const materials = [
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(0xd91d28),
        metalness: 0.16,
        roughness: 0.18,
        clearcoat: 0.9,
        clearcoatRoughness: 0.08,
        emissive: new THREE.Color(0x4f0610),
        emissiveIntensity: 0.08,
      }),
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(0xd91d28),
        metalness: 0.16,
        roughness: 0.18,
        clearcoat: 0.9,
        clearcoatRoughness: 0.08,
        emissive: new THREE.Color(0x4f0610),
        emissiveIntensity: 0.08,
      }),
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(0x118c32),
        metalness: 0.16,
        roughness: 0.18,
        clearcoat: 0.9,
        clearcoatRoughness: 0.08,
        emissive: new THREE.Color(0x063717),
        emissiveIntensity: 0.08,
      }),
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(0x118c32),
        metalness: 0.16,
        roughness: 0.18,
        clearcoat: 0.9,
        clearcoatRoughness: 0.08,
        emissive: new THREE.Color(0x063717),
        emissiveIntensity: 0.08,
      }),
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(0xffdb18),
        metalness: 0.12,
        roughness: 0.16,
        clearcoat: 0.94,
        clearcoatRoughness: 0.06,
        emissive: new THREE.Color(0x715500),
        emissiveIntensity: 0.07,
      }),
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(0xffdb18),
        metalness: 0.12,
        roughness: 0.16,
        clearcoat: 0.94,
        clearcoatRoughness: 0.06,
        emissive: new THREE.Color(0x715500),
        emissiveIntensity: 0.07,
      }),
    ];

    cubeMesh = new THREE.Mesh(geometry, materials);
    cubeMesh.scale.setScalar(INTRO_CUBE_SCALE);
    scene.add(cubeMesh);

    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(geometry),
      new THREE.LineBasicMaterial({ color: 0xfff7d6, transparent: true, opacity: 0.48 }),
    );
    cubeMesh.add(edges);

    const cubeLight = new THREE.PointLight(0xfff1a8, 0.66, 3.2);
    cubeLight.position.set(0.28, 0.34, 0.88);
    cubeMesh.add(cubeLight);
  }

  function buildMicSphere() {
    orbGroup = new THREE.Group();
    orbGroup.visible = false;

    const outerGeometry = new THREE.IcosahedronGeometry(0.57, 7);
    basePositions = new Float32Array(outerGeometry.attributes.position.array);
    outerOrb = new THREE.Mesh(
      outerGeometry,
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(0xffd91a),
        metalness: 0.1,
        roughness: 0.12,
        clearcoat: 1,
        clearcoatRoughness: 0.04,
        transmission: 0.62,
        thickness: 1.8,
        transparent: true,
        opacity: 0.88,
        emissive: new THREE.Color(0x6c5200),
        emissiveIntensity: 0.22,
      }),
    );

    const innerGeometry = new THREE.IcosahedronGeometry(0.34, 5);
    innerOrb = new THREE.Mesh(
      innerGeometry,
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(0x1cab44),
        metalness: 0.05,
        roughness: 0.2,
        clearcoat: 0.88,
        clearcoatRoughness: 0.05,
        transmission: 0.22,
        transparent: true,
        opacity: 0.72,
        emissive: new THREE.Color(0x0c6829),
        emissiveIntensity: 0.18,
      }),
    );

    const haloGeometry = new THREE.SphereGeometry(0.67, 32, 32);
    haloOrb = new THREE.Mesh(
      haloGeometry,
      new THREE.MeshBasicMaterial({
        color: 0xe3131b,
        transparent: true,
        opacity: 0.12,
        side: THREE.BackSide,
      }),
    );

    orbGroup.add(haloOrb, outerOrb, innerOrb);
    orbGroup.userData.baseScale = ORB_VISUAL_SCALE;
    orbGroup.scale.setScalar(ORB_VISUAL_SCALE);
    scene.add(orbGroup);
  }

  function setupIntroRotations() {
    introSequence.length = 0;
    introMotionDuration = 0;

    let currentQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0));
    introBaseQuaternion.copy(currentQuat);

    for (const turn of introTurns) {
      const start = currentQuat.clone();
      const delta = new THREE.Quaternion().setFromAxisAngle(turn.axis, turn.angle);
      const end = currentQuat.clone().multiply(delta);
      introSequence.push({
        start,
        end,
        startTime: introMotionDuration,
        endTime: introMotionDuration + turn.duration,
      });
      introMotionDuration += turn.duration;
      currentQuat = end;
    }

    introFinalQuaternion.copy(currentQuat);
    cubeMesh.quaternion.copy(introBaseQuaternion);
  }

  function mechanicalEase(value) {
    if (value <= 0) return 0;
    if (value >= 1) return 1;
    return value < 0.5 ? 8 * value ** 4 : 1 - ((-2 * value + 2) ** 4) / 2;
  }

  function updateIntroTitles(elapsed) {
    const fadeInStart = Math.max(1.8, introMotionDuration - 0.7);
    const fadeInProgress = THREE.MathUtils.clamp((elapsed - fadeInStart) / 0.55, 0, 1);
    const fadeOutProgress = elapsed > 4.6 ? THREE.MathUtils.clamp((elapsed - 4.6) / 0.28, 0, 1) : 0;
    const opacity = fadeInProgress * (1 - fadeOutProgress);
    introTitleTop.style.opacity = opacity.toFixed(3);
    introTitleBottom.style.opacity = "0";
  }

  function showIntroTitles() {
    introTitleTop.style.opacity = "1";
    introTitleBottom.style.opacity = "0";
  }

  function hideIntroTitles() {
    introTitleTop.style.opacity = "0";
    introTitleBottom.style.opacity = "0";
  }

  function updateIntroCube(elapsed) {
    const activeTurn = introSequence.find((step) => elapsed >= step.startTime && elapsed <= step.endTime);

    if (activeTurn) {
      const progress = (elapsed - activeTurn.startTime) / (activeTurn.endTime - activeTurn.startTime);
      cubeMesh.quaternion.slerpQuaternions(activeTurn.start, activeTurn.end, mechanicalEase(progress));
    } else if (elapsed > introMotionDuration) {
      cubeMesh.quaternion.copy(introFinalQuaternion);
    }

    cubeMesh.position.y = Math.sin(elapsed * 1.8) * 0.007;
    cubeMesh.position.x = Math.sin(elapsed * 0.75) * 0.006;
  }

  function getStateAudioProfile(elapsed) {
    const liveAudioProfile =
      currentVisualState === "listening" ? readLiveAudioProfile?.() ?? null : null;

    if (liveAudioProfile) {
      return {
        bass: Math.min(1, 0.12 + liveAudioProfile.bass * 1.12),
        treble: Math.min(1, 0.08 + liveAudioProfile.treble * 0.96),
        energy: Math.min(1, 0.12 + liveAudioProfile.energy * 1.28),
      };
    }

    if (currentVisualState === "listening") {
      return { bass: 0.11, treble: 0.06, energy: 0.11 + (Math.sin(elapsed * 3) + 1) * 0.02 };
    }
    if (currentVisualState === "thinking") {
      return { bass: 0.09, treble: 0.08, energy: 0.14 + (Math.cos(elapsed * 4) + 1) * 0.025 };
    }
    if (currentVisualState === "speaking") {
      return { bass: 0.16, treble: 0.12, energy: 0.2 + (Math.sin(elapsed * 5.5) + 1) * 0.03 };
    }
    if (currentVisualState === "error") {
      return { bass: 0.05, treble: 0.03, energy: 0.12 };
    }
    return createIdleAudioProfile(elapsed);
  }

  function applyOrbPresentation(bass, treble, energy) {
    if (currentVisualState === "error") {
      outerOrb.material.color.set(new THREE.Color(0xffb36c));
      outerOrb.material.emissive.set(new THREE.Color(0xa11c24));
      innerOrb.material.color.set(new THREE.Color(0xff4d5f));
      innerOrb.material.emissive.set(new THREE.Color(0x810a16));
      haloOrb.material.color.set(new THREE.Color(0xff2c3d));
      haloOrb.material.opacity = 0.18;
    } else {
      const outerHue = 0.135 - energy * 0.02 + bass * 0.016;
      const innerHue = 0.36 - energy * 0.028 + treble * 0.018;
      outerOrb.material.color.setHSL(outerHue, 0.98, 0.56 + energy * 0.08);
      outerOrb.material.emissive.setHSL(0.105 + bass * 0.012, 0.9, 0.17 + energy * 0.12);
      innerOrb.material.color.setHSL(innerHue, 0.84, 0.42 + energy * 0.12);
      innerOrb.material.emissive.setHSL(innerHue, 0.88, 0.13 + energy * 0.11);
      haloOrb.material.color.setHSL(0.992 - treble * 0.018, 0.9, 0.52 + energy * 0.08);
      haloOrb.material.opacity = 0.12 + energy * 0.2;
    }

    const innerScale = 1 + energy * 0.11 + bass * 0.05;
    innerOrb.scale.setScalar(innerScale);
    orbGroup.scale.setScalar((orbGroup.userData.baseScale ?? 1) * (1 + energy * 0.04));
  }

  function animateOrbMotion(energy, { idle = false } = {}) {
    orbGroup.rotation.y += idle ? 0.0018 : 0.004 + energy * 0.012;
    outerOrb.rotation.x += idle ? 0.00045 : 0.0015 + energy * 0.0018;
    innerOrb.rotation.y -= idle ? 0.0009 : 0.0026 + energy * 0.011;
  }

  function distortOrb(bass, treble, energy) {
    const time = clock.getElapsedTime();
    const positions = outerOrb.geometry.attributes.position.array;
    const count = positions.length / 3;
    const pulse = 1 + energy * 0.14;

    for (let index = 0; index < count; index += 1) {
      const offset = index * 3;
      const ox = basePositions[offset];
      const oy = basePositions[offset + 1];
      const oz = basePositions[offset + 2];

      const slowWave = Math.sin(time * 1.1 + ox * 3.8 + oy * 3.1 + oz * 2.9) * (0.022 + bass * 0.11);
      const fastWave = Math.cos(time * 2.8 + ox * 6.2 + oy * 5.1 + oz * 4.8) * (0.01 + treble * 0.042);
      const scale = 1 + (slowWave + fastWave) * pulse;

      positions[offset] = ox * scale;
      positions[offset + 1] = oy * scale;
      positions[offset + 2] = oz * scale;
    }

    outerOrb.geometry.attributes.position.needsUpdate = true;
    outerOrb.geometry.computeVertexNormals();
    applyOrbPresentation(bass, treble, energy);
    animateOrbMotion(energy);
  }

  function settleOrbForIdle(profile) {
    if (!orbGeometryRestoredForIdle) {
      restoreOrbBaseGeometry(outerOrb.geometry.attributes.position.array, basePositions);
      outerOrb.geometry.attributes.position.needsUpdate = true;
      outerOrb.geometry.computeVertexNormals();
      orbGeometryRestoredForIdle = true;
    }

    applyOrbPresentation(profile.bass, profile.treble, profile.energy);
    animateOrbMotion(profile.energy, { idle: true });
  }

  function resetTransitionState() {
    transitionState.isLoading = false;
    transitionState.loadFailed = false;
    transitionState.hasAnimations = false;
    transitionState.animationFinished = false;
  }

  function showCta() {
    ctaLayer.classList.add("visible");
    ctaLayer.setAttribute("aria-hidden", "false");
    ctaButton.disabled = false;
  }

  function hideCta() {
    ctaLayer.classList.remove("visible");
    ctaLayer.setAttribute("aria-hidden", "true");
  }

  function clearTransitionFallbackTimeout() {
    if (!transitionFallbackTimeout) {
      return;
    }

    window.clearTimeout(transitionFallbackTimeout);
    transitionFallbackTimeout = null;
  }

  function cleanupTransitionAsset() {
    clearTransitionFallbackTimeout();

    robotChoreographyActive = false;
    robotChoreographyElapsed = 0;
    cubeMesh.position.x = 0;

    if (transitionMixer) {
      transitionMixer.stopAllAction();
      transitionMixer = null;
    }

    if (transitionRoot) {
      scene.remove(transitionRoot);
      transitionRoot = null;
    }
  }

  function finalizeTransitionToApp() {
    if (stage !== "transition3d") {
      return;
    }

    transitionState.animationFinished = true;
    beginAppReveal();
  }

  function startRobotChoreography() {
    robotChoreographyElapsed = 0;
    robotChoreographyActive = true;
    cubeBaseX = cubeMesh.position.x;

    transitionRoot.scale.setScalar(ROBOT_SCALE);
    transitionRoot.position.set(ROBOT_OFFSCREEN_X, 0, 0);
    transitionRoot.rotation.set(0, ROBOT_FACE_CUBE_Y, 0);
  }

  function updateRobotChoreography(delta) {
    if (!robotChoreographyActive || !transitionRoot) {
      return;
    }

    robotChoreographyElapsed += delta;
    const { name, progress } = getRobotChoreographyPhase(robotChoreographyElapsed);
    const eased = easeInOut(progress);

    if (name === "enter") {
      transitionRoot.position.x = THREE.MathUtils.lerp(
        ROBOT_OFFSCREEN_X,
        ROBOT_PUSH_STANDBY_X,
        eased,
      );
      transitionRoot.rotation.y = ROBOT_FACE_CUBE_Y;
    } else if (name === "faceCamera") {
      transitionRoot.position.x = ROBOT_PUSH_STANDBY_X;
      transitionRoot.rotation.y = THREE.MathUtils.lerp(ROBOT_FACE_CUBE_Y, ROBOT_FACE_CAMERA_Y, eased);
    } else if (name === "spin") {
      // Spin around the camera-facing heading, damping the amplitude toward the
      // end so it settles cleanly on the camera instead of swinging back from
      // the left (which read like a head-shake "no" right before leaving).
      transitionRoot.position.x = ROBOT_PUSH_STANDBY_X;
      const damping = 1 - easeInOut(Math.max(0, (progress - 0.7) / 0.3));
      transitionRoot.rotation.y =
        ROBOT_FACE_CAMERA_Y + Math.sin(progress * Math.PI * 2) * 0.6 * damping;
    } else if (name === "approach") {
      // Hold the camera gaze briefly so the spin clearly settles, THEN turn
      // toward the cube. Starting the turn instantly after the spin read as a
      // head-shake; the short hold separates "done spinning" from "turning away".
      const turn = progress < 0.2 ? 0 : easeInOut(Math.min(1, (progress - 0.2) / 0.5));
      transitionRoot.rotation.y = THREE.MathUtils.lerp(ROBOT_FACE_CAMERA_Y, ROBOT_FACE_CUBE_Y, turn);
      transitionRoot.position.x = THREE.MathUtils.lerp(
        ROBOT_PUSH_STANDBY_X,
        ROBOT_CUBE_CONTACT_X,
        eased,
      );
    } else if (name === "lastLook") {
      // One final glance at the camera: turn to face it, hold the gaze, turn back.
      // Never overshoot the camera axis (that read like shaking the head "no").
      transitionRoot.position.x = ROBOT_CUBE_CONTACT_X;
      let look;
      if (progress < 0.35) {
        look = easeInOut(progress / 0.35); // cube -> camera
      } else if (progress < 0.7) {
        look = 1; // hold on camera
      } else {
        look = 1 - easeInOut((progress - 0.7) / 0.3); // camera -> cube
      }
      transitionRoot.rotation.y = THREE.MathUtils.lerp(ROBOT_FACE_CUBE_Y, ROBOT_FACE_CAMERA_Y, look);
    } else if (name === "turnBack") {
      // Settle back to face the cube.
      transitionRoot.position.x = ROBOT_CUBE_CONTACT_X;
      transitionRoot.rotation.y = ROBOT_FACE_CUBE_Y;
    } else if (name === "windup") {
      // Step back to gather momentum.
      transitionRoot.position.x = THREE.MathUtils.lerp(
        ROBOT_CUBE_CONTACT_X,
        ROBOT_WINDUP_X,
        eased,
      );
      transitionRoot.rotation.y = ROBOT_FACE_CUBE_Y;
    } else if (name === "push") {
      // Charge from the windup point and shove the cube off-screen.
      const robotX = THREE.MathUtils.lerp(ROBOT_WINDUP_X, SCENE_EXIT_X, eased);
      transitionRoot.position.x = robotX;
      transitionRoot.rotation.y = ROBOT_FACE_CUBE_Y;
      // Cube only moves once the robot reaches contact, never while winding up.
      if (robotX <= ROBOT_CUBE_CONTACT_X) {
        cubeMesh.position.x = robotX - (ROBOT_CUBE_CONTACT_X - cubeBaseX);
      }
    } else {
      robotChoreographyActive = false;
      if (stage === "transition3d") {
        beginAppReveal();
      }
    }
  }

  function loadAndPlayTransitionAsset() {
    cleanupTransitionAsset();

    transitionState.isLoading = true;

    transitionLoader.load(
      TRANSITION_MODEL_URL,
      (gltf) => {
        transitionState.isLoading = false;
        transitionRoot = gltf.scene;
        scene.add(transitionRoot);

        if (gltf.animations?.length) {
          // Embedded clip owns the whole transition; the cube is not part of it.
          transitionState.hasAnimations = true;
          cubeMesh.visible = false;
          transitionRoot.position.set(0, 0, 0);
          transitionRoot.scale.setScalar(1);
          transitionMixer = new THREE.AnimationMixer(transitionRoot);
          transitionMixer.addEventListener("finished", finalizeTransitionToApp);
          const action = transitionMixer.clipAction(gltf.animations[0]);
          action.clampWhenFinished = true;
          action.setLoop(THREE.LoopOnce, 1);
          action.play();
          return;
        }

        // No embedded clip: scripted choreography. The cube stayed visible and
        // frozen since the click, so the robot just walks into the live scene.
        transitionState.hasAnimations = true;
        startRobotChoreography();
      },
      undefined,
      () => {
        transitionState.isLoading = false;
        transitionState.loadFailed = true;
        enterApp();
      },
    );
  }

  function enterCta() {
    if (stage === "cta") {
      return;
    }

    stage = getNextSceneStageAfterIntro();
    cubeMesh.visible = true;
    orbGroup.visible = false;
    showIntroTitles();
    showCta();
  }

  function beginTransition3d() {
    if (stage !== "cta" || transitionState.isLoading) {
      return;
    }

    resetTransitionState();
    stage = "transition3d";
    ctaButton.disabled = true;
    hideCta();
    hideIntroTitles();
    // Keep the cube exactly where it is and visible. Hiding it here left a ~1s
    // empty gap while the .glb loaded, which broke the illusion of continuity.
    // The cube only leaves the scene when the robot actually pushes it.
    loadAndPlayTransitionAsset();
  }

  function onCtaClick(event) {
    event.preventDefault();
    beginTransition3d();
  }

  function setOrbGroupOpacity(factor) {
    const clamped = Math.min(1, Math.max(0, factor));
    for (const mesh of [outerOrb, innerOrb, haloOrb]) {
      mesh.material.transparent = true;
      mesh.material.opacity = getMeshBaseOpacity(mesh) * clamped;
    }
  }

  function beginAppReveal() {
    if (stage === "appReveal" || stage === "app") {
      return;
    }

    stage = "appReveal";
    appRevealElapsed = 0;
    hideCta();
    cleanupTransitionAsset();
    cubeMesh.visible = false;

    // Remember the orbe's resting opacities so the reveal can fade them in.
    for (const mesh of [outerOrb, innerOrb, haloOrb]) {
      getMeshBaseOpacity(mesh);
    }

    orbGroup.visible = true;
    orbGroup.scale.setScalar(0.0001);
    setOrbGroupOpacity(0);
    setStatus("idle");
  }

  function updateAppReveal(delta) {
    appRevealElapsed += delta;
    const { phase, birth, done } = getAppRevealState(appRevealElapsed);

    if (phase === "breath") {
      // Stage stays empty for a beat: orb invisible, gathering.
      orbGroup.visible = false;
      return;
    }

    orbGroup.visible = true;

    // Star-birth energy: bright, agitated at first, settling toward calm idle.
    const settle = 1 - birth;
    const energy = 0.16 + settle * 0.6;
    const bass = 0.12 + settle * 0.32;
    const treble = 0.1 + settle * 0.26;

    // Distort the orb during birth so it shimmers into being.
    // (distortOrb -> applyOrbPresentation also writes orbGroup.scale, so the
    // emergence scale must be applied AFTER this call to win.)
    distortOrb(bass, treble, energy);

    // Scale pops from a spark to full size with a slight elastic overshoot.
    const popped = easeOutBack(birth);
    const baseScale = orbGroup.userData.baseScale ?? 1;
    orbGroup.scale.setScalar(baseScale * Math.max(0.0001, popped));

    // Opacity fades in quickly, the halo flares as the "spark" then relaxes.
    setOrbGroupOpacity(Math.min(1, birth * 1.4));
    haloOrb.material.opacity = (haloOrb.userData.baseOpacity ?? 0.12) * (1 + Math.sin(birth * Math.PI) * 3);

    if (done) {
      enterApp();
    }
  }

  function enterApp() {
    if (stage === "app") {
      return;
    }

    stage = "app";
    hideCta();
    cleanupTransitionAsset();
    cubeMesh.visible = false;
    orbGroup.visible = true;
    orbGroup.scale.setScalar(orbGroup.userData.baseScale ?? 1);
    setOrbGroupOpacity(1);
    orbGeometryRestoredForIdle = false;
    appPage.style.opacity = "1";
    appPage.style.pointerEvents = "auto";
    setStatus("idle");
  }

  function onResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  }

  function animate() {
    requestAnimationFrame(animate);
    const elapsed = clock.getElapsedTime();
    const delta = Math.max(0, elapsed - lastElapsed);
    lastElapsed = elapsed;

    if (stage === "intro") {
      updateIntroCube(elapsed);
      updateIntroTitles(elapsed);

      if (elapsed >= 5 && !introCompleted) {
        introCompleted = true;
        enterCta();
      }
    } else if (stage === "app") {
      const profile = getStateAudioProfile(elapsed);
      if (currentVisualState === "idle") {
        settleOrbForIdle(profile);
      } else {
        orbGeometryRestoredForIdle = false;
        distortOrb(profile.bass, profile.treble, profile.energy);
      }
    } else if (stage === "transition3d") {
      if (transitionMixer) {
        transitionMixer.update(delta);
      } else {
        updateRobotChoreography(delta);
      }
    } else if (stage === "appReveal") {
      updateAppReveal(delta);
    }

    renderer.render(scene, camera);
  }

  buildScene();
  animate();

  return {
    setVisualState(state, message) {
      setStatus(state, message);
      if (state !== "error") {
        clearError();
      }
    },
    showError,
    clearError,
  };
}
