import * as THREE from 'three'

const BULB_OFF = new THREE.Color(0x77756c)
const BULB_ON = new THREE.Color(0xfff0c0)

/**
 * A lamp you can see: a shade, a bulb and its light. A hanging lamp has its origin at the bulb,
 * a standing lamp at the floor. `power` is the light at full night.
 */
export function createLamp(kind: 'hanging' | 'standing', power: number, reach: number) {
  const object = new THREE.Group()
  const dark = new THREE.MeshLambertMaterial({ color: 0x3a404c, flatShading: true })
  const bulbY = kind === 'hanging' ? 0 : 1.45
  const part = (geometry: THREE.BufferGeometry, y: number, material: THREE.Material = dark) => {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.y = y
    object.add(mesh)
    return mesh
  }
  if (kind === 'hanging') {
    part(new THREE.CylinderGeometry(0.012, 0.012, 1, 4), 0.75)
  } else {
    part(new THREE.CylinderGeometry(0.16, 0.18, 0.04, 8), 0.02).castShadow = true
    part(new THREE.CylinderGeometry(0.02, 0.02, 1.4, 5), 0.72).castShadow = true
  }
  // The shade is cloth: it glows with the bulb.
  const shade = new THREE.MeshLambertMaterial({ color: 0xd8ccb0, emissive: 0xffc870, emissiveIntensity: 0, flatShading: true, side: THREE.DoubleSide })
  part(new THREE.CylinderGeometry(0.1, 0.34, 0.26, 8, 1, true), bulbY + 0.12, shade)
  const bulb = new THREE.MeshBasicMaterial({ color: BULB_OFF })
  part(new THREE.SphereGeometry(0.1, 8, 6), bulbY, bulb)
  const light = new THREE.PointLight(0xffd9a0, 0, reach, 1.5)
  light.position.y = bulbY - 0.1
  object.add(light)

  return {
    object,
    /** 0 = off (day), 1 = full (night). */
    set(amount: number) {
      light.intensity = amount * power
      bulb.color.lerpColors(BULB_OFF, BULB_ON, amount)
      shade.emissiveIntensity = amount * 0.9
    },
  }
}
