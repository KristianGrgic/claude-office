import * as THREE from 'three'
import type { Models } from './models.ts'

/** The size of the door frame. The wall has an opening of this size. */
export const DOOR_W = 0.98
export const DOOR_H = 2.02
const SWING = Math.PI * 0.48 // almost a quarter turn
const SPEED = 7

/** A door in a wall along the x axis. It swings toward +z, into the room. */
export interface Door {
  /** The frame and the door leaf. Its origin is the middle of the frame on the floor. */
  object: THREE.Object3D
  /** Call every frame. The door swings open while `open` is true and closes again after. */
  tick(open: boolean, dt: number): void
}

export function createDoor(models: Models | null): Door {
  let object: THREE.Object3D
  let leaf: THREE.Object3D | undefined
  if (models) {
    object = models.furniture('doorway')
    leaf = object.getObjectByName('door') // its origin is at the hinge
  } else {
    // A plain door: a pivot at the hinge with the leaf next to it.
    object = new THREE.Group()
    leaf = new THREE.Group()
    leaf.position.x = -DOOR_W / 2
    const panel = new THREE.Mesh(
      new THREE.BoxGeometry(DOOR_W, DOOR_H, 0.06),
      new THREE.MeshLambertMaterial({ color: 0x7a5236, flatShading: true }),
    )
    panel.position.set(DOOR_W / 2, DOOR_H / 2, 0)
    panel.castShadow = true
    leaf.add(panel)
    object.add(leaf)
  }
  let amount = 0 // 0 = closed, 1 = open
  return {
    object,
    tick(open, dt) {
      amount += ((open ? 1 : 0) - amount) * Math.min(1, dt * SPEED)
      if (leaf) leaf.rotation.y = -amount * SWING
    },
  }
}
