import * as THREE from 'three'
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js'
import type { AgentState } from '../../../shared/state.ts'
import { modelFamily } from '../format.ts'
import { cellCenter, type Cell } from './layout.ts'
import type { CharacterName, Models } from './models.ts'

/** Tag colour and character model per role. Change a row to change who plays the role. */
const ROLES: Record<string, { color: number; model: CharacterName }> = {
  Implementer: { color: 0x4f8fd9, model: 'male-a' },
  Reviewer: { color: 0xd9644f, model: 'female-a' },
  'Fit reviewer': { color: 0xd99a4f, model: 'female-b' },
  'Browser verifier': { color: 0x56b870, model: 'male-b' },
  'Test runner': { color: 0x9a6fd0, model: 'female-c' },
  Explorer: { color: 0x3fb5b0, model: 'male-c' },
  'Plan agent': { color: 0xd06fa8, model: 'female-d' },
}
const BOSS = { color: 0x6c7cff, model: 'male-d' as CharacterName }
const DEFAULT = { color: 0x8a93a3, model: 'male-e' as CharacterName }

const WALK_SPEED = 3.5 // cells per second
/** A sofa seat is this much lower than a desk chair. */
const SOFA_LOWER = 0.16
const FADE = 0.2 // seconds between two animations
/** How long a character shakes its head and shows the error after a failed tool call. */
const FAIL_SECONDS = 3

export interface Character {
  group: THREE.Group
  /** Refreshes the name tag, the bubble and the look from the agent state. */
  update(agent: AgentState): void
  /** Shows fixed bubble text until called with null. */
  say(text: string | null): void
  /** Shows or hides a sheet of paper in the character's hand. */
  carry(on: boolean): void
  /** Puts a hat on the character: a cap in the role's colour, or a crown. Null = no hat. */
  wear(hat: Hat): void
  /** A short name tag shows the role only, without the model. */
  shortTag(on: boolean): void
  /** Sits on the chair at a cell. With sofaFace: sits relaxed on a sofa seat and faces that direction. */
  sitAt(cell: Cell, sofaFace?: number): void
  standAt(cell: Cell): void
  walk(path: Cell[], onArrive: () => void): void
  /** The animation to play while standing still, for example at a station. Null = idle. */
  act(clip: string | null): void
  /** Called every frame: time and frame duration in seconds. */
  tick(time: number, dt: number): void
  dispose(): void
}

function bubbleText(agent: AgentState): string {
  if (agent.status === 'idle') return ''
  if (agent.status === 'waiting') return agent.summary || 'Waiting for you'
  const tool = agent.tool?.split('__').pop() // mcp__Server__navigate -> navigate
  if (tool) return agent.summary ? `${tool} · ${agent.summary}` : tool
  return agent.summary || '…'
}

/** An arm movement on top of the animation: waving for attention, or typing at the desk. */
type Gesture = 'wave' | 'type' | null

export type Hat = 'cap' | 'crown' | null

/** The look of a character: how high it sits, and how it animates. */
interface Body {
  object: THREE.Object3D
  /** Where a hat goes: the part that carries it, the height of the top of the head there, and the size of the head. */
  head: { parent: THREE.Object3D; y: number; z: number; size: number }
  /** Where the character's origin is while it sits: height above the floor, and distance forward from the seat center. */
  seatedY: number
  seatedZ: number
  setColor(color: number): void
  animate(pose: string, gesture: Gesture, time: number, dt: number): void
}

/** Fallback when the models did not load: a capsule and a head. */
function placeholderBody(): Body {
  const object = new THREE.Group()
  const material = new THREE.MeshLambertMaterial({ flatShading: true })
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.5, 2, 8), material)
  body.position.y = 0.47
  const head = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.2, 1),
    new THREE.MeshLambertMaterial({ color: 0xf0c8a0, flatShading: true }),
  )
  head.position.y = 1.12
  body.castShadow = head.castShadow = true
  object.add(body, head)
  return {
    object,
    head: { parent: object, y: 1.3, z: 0, size: 0.9 },
    seatedY: 0.28,
    seatedZ: 0,
    setColor: (color) => material.color.setHex(color),
    animate(pose, _gesture, time) {
      object.position.y = pose === 'walk' ? Math.abs(Math.sin(time * 10)) * 0.06 : 0
    },
  }
}

function modelBody(models: Models, name: CharacterName): Body {
  const { object, clips } = models.character(name)
  const mixer = new THREE.AnimationMixer(object)
  let current: THREE.AnimationAction | undefined
  const armRight = object.getObjectByName('arm-right')
  const armLeft = object.getObjectByName('arm-left')
  let currentPose = ''
  return {
    object,
    // The head bone moves with every animation. The numbers are in the model's own units.
    head: { parent: object.getObjectByName('head') ?? object, y: 0.33, z: -0.03, size: 1 },
    // The sit animation puts the hips just above the origin. The seat top is at 0.59, the backrest behind.
    seatedY: 0.54,
    seatedZ: 0.1,
    setColor() {},
    animate(pose, gesture, time, dt) {
      if (pose !== currentPose) {
        currentPose = pose
        const clip = THREE.AnimationClip.findByName(clips, pose)
        const next = clip && mixer.clipAction(clip)
        if (next) {
          next.reset().fadeIn(FADE).play()
          current?.fadeOut(FADE)
          current = next
        }
      }
      mixer.update(dt)
      // Gestures overwrite the arm bones after the animation has set them.
      // In the rest pose the arms point sideways: z lifts or lowers them, y swings them forward.
      if (gesture === 'wave') {
        armRight?.rotation.set(0, 0, -0.9 + Math.sin(time * 9) * 0.4)
      } else if (gesture === 'type') {
        armRight?.rotation.set(0, 1.25, 0.25 + Math.sin(time * 14) * 0.12)
        armLeft?.rotation.set(0, -1.25, -0.25 + Math.sin(time * 14 + 2) * 0.12)
      }
    },
  }
}

export function createCharacter(isBoss: boolean, models: Models | null, onClick: () => void): Character {
  const group = new THREE.Group()
  // An invisible box that takes the mouse click for the whole character.
  const hitBox = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.5, 0.8), new THREE.MeshBasicMaterial({ visible: false }))
  hitBox.position.y = 0.75
  hitBox.userData.onClick = onClick
  group.add(hitBox)
  if (isBoss) group.scale.setScalar(1.15)
  // The report a worker carries to the boss.
  const paper = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.32, 0.02), new THREE.MeshLambertMaterial({ color: 0xffffff }))
  paper.position.set(0.2, 0.62, 0.3)
  paper.rotation.x = -0.5
  paper.visible = false
  group.add(paper)

  const element = document.createElement('div')
  element.className = 'character'
  const bubble = document.createElement('div')
  const tag = document.createElement('div')
  element.append(bubble, tag)
  tag.addEventListener('click', onClick)
  const label = new CSS2DObject(element)
  label.position.y = 1.5
  label.center.set(0.5, 1) // anchor the bottom edge, so the bubble grows upward
  group.add(label)

  let body: Body | undefined
  let bodyModel: CharacterName | undefined
  let hat: Hat = null
  let hatColor = 0
  let hatObject: THREE.Object3D | undefined
  let working = false
  let waiting = false
  let seated = false
  let onSofa = false
  let standClip: string | null = null
  let stateText = ''
  let tagName = ''
  let tagModel = ''
  let short = false
  let seenErrors: number | undefined // undefined until the first update: old errors cause no reaction
  let failText = ''
  let failLeft = 0 // seconds
  let fixedText: string | null = null
  let path: { x: number; z: number }[] = []
  let onArrive: (() => void) | undefined
  const phase = Math.random() * Math.PI * 2

  function setLook(look: { color: number; model: CharacterName }) {
    if (!body || (models && bodyModel !== look.model)) {
      if (body) group.remove(body.object)
      body = models ? modelBody(models, look.model) : placeholderBody()
      bodyModel = look.model
      group.add(body.object)
      hatColor = -1 // the hat sat on the old body
    }
    body.setColor(look.color)
    if (look.color !== hatColor) {
      hatColor = look.color
      dress()
    }
    tag.style.borderBottom = `2px solid #${look.color.toString(16).padStart(6, '0')}`
  }
  /** Builds the hat anew: for another hat, another role colour or another body. */
  function dress() {
    hatObject?.removeFromParent()
    hatObject = undefined
    if (!hat || !body) return
    const { parent, y, z, size } = body.head
    const part = (geometry: THREE.BufferGeometry, color: number, dy: number, dz: number) => {
      const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color, flatShading: true }))
      mesh.position.set(0, dy, dz)
      mesh.castShadow = true
      return mesh
    }
    hatObject = new THREE.Group()
    if (hat === 'crown') {
      hatObject.add(part(new THREE.CylinderGeometry(0.2, 0.15, 0.16, 6), 0xe6b422, 0.08, 0))
    } else {
      hatObject.add(part(new THREE.BoxGeometry(0.48, 0.1, 0.37), hatColor, 0.05, 0), part(new THREE.BoxGeometry(0.34, 0.03, 0.16), hatColor, 0.015, 0.26))
    }
    hatObject.position.set(0, y, z)
    hatObject.scale.setScalar(size)
    parent.add(hatObject)
  }
  setLook(isBoss ? BOSS : DEFAULT)

  function showBubble() {
    const text = failLeft > 0 ? failText : (fixedText ?? stateText)
    bubble.textContent = text
    bubble.className = text ? (failLeft > 0 ? 'bubble failed' : 'bubble') : 'bubble hidden'
  }
  showBubble()

  function showTag() {
    tag.textContent = tagName
    if (!tagModel) return
    // The model is a coloured chip, so the costly models stand out. A short tag keeps only a dot.
    const chip = document.createElement('span')
    chip.className = `model ${modelFamily(tagModel)}${short ? ' dot' : ''}`
    chip.textContent = short ? '' : tagModel
    tag.append(chip)
  }

  function placeAt(cell: Cell) {
    const p = cellCenter(cell)
    group.position.set(p.x, 0, p.z)
    path = []
  }

  return {
    group,
    update(agent) {
      const name = isBoss ? 'Boss' : (agent.role ?? agent.agentType ?? 'Agent')
      tag.className = `tag ${agent.status}`
      tagName = (agent.status === 'waiting' ? '! ' : '') + name
      tagModel = agent.model ?? ''
      showTag()
      working = agent.status === 'working'
      waiting = agent.status === 'waiting'
      if (!isBoss) setLook(ROLES[agent.role ?? ''] ?? DEFAULT)
      stateText = bubbleText(agent)
      if (seenErrors !== undefined && agent.errors > seenErrors) {
        const call = [...agent.history].reverse().find((c) => c.error)
        failText = `✕ ${call?.tool.split('__').pop() ?? 'Tool'} failed`
        failLeft = FAIL_SECONDS
      }
      seenErrors = agent.errors
      showBubble()
    },
    say(text) {
      fixedText = text
      showBubble()
    },
    carry(on) {
      paper.visible = on
    },
    wear(next) {
      if (next === hat) return
      hat = next
      dress()
    },
    shortTag(on) {
      short = on
      showTag()
    },
    sitAt(cell, sofaFace) {
      placeAt(cell)
      const face = sofaFace ?? 0
      group.position.x += Math.sin(face) * body!.seatedZ
      group.position.z += Math.cos(face) * body!.seatedZ
      group.rotation.y = face
      seated = true
      onSofa = sofaFace !== undefined
    },
    standAt(cell) {
      placeAt(cell)
      seated = false
    },
    walk(cells, arrive) {
      seated = false
      path = cells.map(cellCenter)
      onArrive = arrive
      if (!cells.length) {
        onArrive = undefined
        arrive()
      }
    },
    act(clip) {
      standClip = clip
    },
    tick(time, dt) {
      const target = path[0]
      if (target) {
        const dx = target.x - group.position.x
        const dz = target.z - group.position.z
        const distance = Math.hypot(dx, dz)
        const step = WALK_SPEED * dt
        if (distance <= step) {
          group.position.x = target.x
          group.position.z = target.z
          path.shift()
          if (!path.length) {
            const arrive = onArrive
            onArrive = undefined
            arrive?.()
          }
        } else {
          group.position.x += (dx / distance) * step
          group.position.z += (dz / distance) * step
          group.rotation.y = Math.atan2(dx, dz)
        }
      }
      const walking = path.length > 0
      // After a failed tool call the character shakes its head for a moment.
      if (failLeft > 0) {
        failLeft -= dt
        body!.object.rotation.y = failLeft > 0 ? Math.sin(time * 16) * 0.35 : 0
        if (failLeft <= 0) showBubble()
      }
      // A working character at its desk bobs a little.
      const atDesk = seated && !onSofa
      group.position.y = !seated ? 0 : onSofa ? body!.seatedY - SOFA_LOWER : body!.seatedY + (working ? Math.abs(Math.sin(time * 6 + phase)) * 0.04 : 0)
      const gesture = walking ? null : waiting ? 'wave' : atDesk && working ? 'type' : null
      body!.animate(walking ? 'walk' : seated ? 'sit' : (standClip ?? 'idle'), gesture, time, dt)
    },
    dispose() {
      paper.geometry.dispose()
      paper.material.dispose()
      element.remove()
    },
  }
}
