import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js'

// Kenney "Mini Characters" and "Furniture Kit", both CC0. Files live in web/public/models.
const FURNITURE = [
  'desk', 'chairDesk', 'computerScreen', 'doorway', 'pottedPlant', 'bookcaseOpen',
  'kitchenCabinet', 'kitchenBar', 'kitchenCoffeeMachine', 'loungeSofa', 'tableCoffee', 'tableRound',
] as const
const CHARACTERS = [
  'male-a', 'male-b', 'male-c', 'male-d', 'male-e', 'male-f',
  'female-a', 'female-b', 'female-c', 'female-d', 'female-e', 'female-f',
] as const

export type FurnitureName = (typeof FURNITURE)[number]
export type CharacterName = (typeof CHARACTERS)[number]

const FURNITURE_SCALE = 2 // the kit is modelled at half our grid size
const CHARACTER_HEIGHT = 1.3

export interface Models {
  /** A copy of a furniture model, centered on its footprint with its base at y = 0. */
  furniture(name: FurnitureName): THREE.Group
  /** A copy of a character, feet at y = 0, with its animation clips (idle, walk, sit, ...). */
  character(name: CharacterName): { object: THREE.Group; clips: THREE.AnimationClip[] }
}

function withShadows(object: THREE.Object3D) {
  object.traverse((child) => {
    if (child instanceof THREE.Mesh) child.castShadow = child.receiveShadow = true
  })
}

export async function loadModels(): Promise<Models> {
  const loader = new GLTFLoader()
  const load = (path: string) => loader.loadAsync(`/models/${path}.glb`)
  const [furniture, characters] = await Promise.all([
    Promise.all(FURNITURE.map((name) => load(`furniture/${name}`))),
    Promise.all(CHARACTERS.map((name) => load(`characters/character-${name}`))),
  ])

  return {
    furniture(name) {
      const model = furniture[FURNITURE.indexOf(name)].scene.clone()
      model.scale.setScalar(FURNITURE_SCALE)
      const box = new THREE.Box3().setFromObject(model)
      const center = box.getCenter(new THREE.Vector3())
      model.position.set(-center.x, -box.min.y, -center.z)
      withShadows(model)
      return new THREE.Group().add(model)
    },
    character(name) {
      const gltf = characters[CHARACTERS.indexOf(name)]
      const model = cloneSkinned(gltf.scene)
      const height = new THREE.Box3().setFromObject(gltf.scene).getSize(new THREE.Vector3()).y
      model.scale.setScalar(CHARACTER_HEIGHT / height)
      withShadows(model)
      return { object: new THREE.Group().add(model), clips: gltf.animations }
    },
  }
}
