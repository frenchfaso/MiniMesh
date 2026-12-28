// Some devices expose individual contacts. Keep OrbitControls in charge of
// pointer lifetimes and one/two-finger gestures, taking over only movement.
export function threeFingerPan(el, controls) {
  const contacts = new Map()
  let claimed = false
  el.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'touch' || !controls.enabled || !controls.enablePan) return
    el.setPointerCapture(event.pointerId)
    contacts.set(event.pointerId, [event.clientX, event.clientY])
    if (contacts.size === 3) {
      claimed = true
      controls.dispatchEvent({ type: 'start' })
    }
  })
  el.addEventListener('pointermove', (event) => {
    const point = contacts.get(event.pointerId)
    if (!point) return
    const dx = event.clientX - point[0]
    const dy = event.clientY - point[1]
    point[0] = event.clientX
    point[1] = event.clientY
    if (!claimed) return
    // Suppress residual orbit/pinch while fingers lift one at a time.
    event.stopPropagation()
    if (contacts.size !== 3 || !controls.enabled || !controls.enablePan) return
    // Each event moves one contact, so it contributes a third of its
    // displacement to the centroid. A pinch alone has zero net translation.
    controls.pan(dx / 3, dy / 3)
  })
  function release(event) {
    contacts.delete(event.pointerId)
    if (!contacts.size) claimed = false
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
    el.addEventListener(type, release)
}
