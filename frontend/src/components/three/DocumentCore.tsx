/**
 * DocumentCore — the hero scene.
 *
 * The metaphor is literal, not decorative:
 *   • three translucent sheets  = the pages of the document
 *   • travelling scan band      = the page-render / vision pass
 *   • glass aperture in front   = the "lens" that reads the page
 *   • emissive nodes + filaments = chunks and their retrieval paths
 *   • sparse particles          = tokenised text in the embedding space
 *
 * Everything is pointer-reactive and time-driven with damping, so it stays
 * smooth. If WebGL is missing the parent renders a static SVG poster.
 */

import { Line } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { useReducedMotion } from '../../hooks/useMedia'

export type NodeKind = 'text' | 'visual'

interface NodeSpec {
  position: [number, number, number]
  kind: NodeKind
  label: string
  detail: string
}

const NODES: NodeSpec[] = [
  { position: [-1.66, 0.86, 0.0], kind: 'text', label: 'Text layer', detail: 'Extracted Markdown, 1 200 / 400 chunks' },
  { position: [1.72, 1.02, -0.1], kind: 'visual', label: 'Figure 1 · chart', detail: 'Axis values read from a rendered page' },
  { position: [1.78, -0.74, 0.15], kind: 'visual', label: 'Figure 2 · diagram', detail: 'Spatial layout + arrow directions' },
  { position: [-1.54, -1.02, 0.1], kind: 'text', label: 'Table 1', detail: 'Row and column relationships preserved' },
  { position: [1.24, 1.44, 0.3], kind: 'text', label: 'Retrieved chunk', detail: 'Top-k of FAISS ∪ BM25, weights 0.5 / 0.5' },
]

const TEXT_NODE_COLOR = '#2e63e0'
const VISUAL_NODE_COLOR = '#0d8a84'

function damp(current: number, target: number, lambda: number, delta: number) {
  return THREE.MathUtils.damp(current, target, lambda, delta)
}

/** Faint horizontal type-lines on each page, generated once. */
function PageLines({ count = 12, width = 1.66 }: { count?: number; width?: number }) {
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry()
    const points: number[] = []
    for (let i = 0; i < count; i += 1) {
      const y = 0.86 - i * 0.155
      const w = i % 4 === 3 ? width * 0.55 : width * (0.65 + ((i * 37) % 30) / 100)
      points.push(-w / 2, y, 0.001, w / 2, y, 0.001)
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
    return g
  }, [count, width])

  return (
    <lineSegments geometry={geometry}>
      <lineBasicMaterial color="#6d7684" transparent opacity={0.3} />
    </lineSegments>
  )
}

function Sheet({
  index,
  total,
  reducedMotion,
}: {
  index: number
  total: number
  reducedMotion: boolean
}) {
  const group = useRef<THREE.Group>(null)
  const base = (index - (total - 1) / 2) * 0.3

  useFrame((state, delta) => {
    if (!group.current) return
    const t = state.clock.elapsedTime
    const drift = reducedMotion ? 0 : Math.sin(t * 0.45 + index * 1.3) * 0.03
    group.current.position.z = damp(group.current.position.z, base + drift, 3, delta)
    group.current.rotation.z = damp(
      group.current.rotation.z,
      (index - 1) * 0.026 + (reducedMotion ? 0 : Math.sin(t * 0.3 + index) * 0.012),
      3,
      delta,
    )
    group.current.position.x = damp(group.current.position.x, (index - 1) * -0.1, 3, delta)
    group.current.rotation.y = damp(group.current.rotation.y, (index - 1) * 0.05, 3, delta)
  })

  return (
    <group ref={group} position={[0, 0, base]}>
      <mesh>
        <planeGeometry args={[2.05, 2.72]} />
        <meshBasicMaterial
          color={index === total - 1 ? '#ffffff' : '#f4f3ef'}
          transparent
          opacity={index === total - 1 ? 1 : 0.9}
          toneMapped={false}
        />
      </mesh>
      {/* page edge */}
      <lineSegments>
        <edgesGeometry args={[new THREE.PlaneGeometry(2.05, 2.72)]} />
        <lineBasicMaterial color="#1b222c" transparent opacity={index === total - 1 ? 0.3 : 0.14} />
      </lineSegments>
      {index === total - 1 && <PageLines />}
      {index === total - 1 && (
        <group position={[0, 1.0, 0.002]}>
          <mesh position={[-0.3, 0, 0]}>
            <planeGeometry args={[0.92, 0.062]} />
            <meshBasicMaterial color="#1b222c" transparent opacity={0.55} />
          </mesh>
          <mesh position={[-0.48, -0.19, 0]}>
            <planeGeometry args={[0.56, 0.024]} />
            <meshBasicMaterial color="#98a0ac" transparent opacity={0.7} />
          </mesh>
        </group>
      )}
    </group>
  )
}

function ScanBand({ reducedMotion }: { reducedMotion: boolean }) {
  const mesh = useRef<THREE.Mesh>(null)
  const glow = useRef<THREE.Mesh>(null)

  useFrame((state) => {
    if (!mesh.current || !glow.current) return
    const t = reducedMotion ? 0.2 : (state.clock.elapsedTime * 0.24) % 1
    const y = 1.36 - t * 2.72
    mesh.current.position.y = y
    glow.current.position.y = y
    const fade = Math.sin(Math.PI * t)
    const material = mesh.current.material as THREE.MeshBasicMaterial
    const glowMaterial = glow.current.material as THREE.MeshBasicMaterial
    material.opacity = 0.12 + fade * 0.34
    glowMaterial.opacity = 0.02 + fade * 0.08
  })

  return (
    <group position={[0, 0, 0.62]}>
      <mesh ref={mesh}>
        <planeGeometry args={[2.05, 0.014]} />
        <meshBasicMaterial color="#2e63e0" transparent opacity={0.42} toneMapped={false} />
      </mesh>
      <mesh ref={glow}>
        <planeGeometry args={[2.05, 0.26]} />
        <meshBasicMaterial color="#7fa8f7" transparent opacity={0.055} toneMapped={false} depthWrite={false} />
      </mesh>
    </group>
  )
}

function Aperture({ reducedMotion }: { reducedMotion: boolean }) {
  const group = useRef<THREE.Group>(null)
  const blades = useRef<THREE.Group>(null)
  const { viewport } = useThree()

  useFrame((state, delta) => {
    if (!group.current || !blades.current) return
    const { pointer } = state
    const scale = Math.min(1, viewport.width / 9)
    group.current.position.x = damp(group.current.position.x, 0.02 + pointer.x * 0.34, 2.4, delta)
    group.current.position.y = damp(group.current.position.y, 0.1 + pointer.y * 0.2, 2.4, delta)
    group.current.rotation.x = damp(group.current.rotation.x, -pointer.y * 0.22, 2, delta)
    group.current.rotation.y = damp(group.current.rotation.y, pointer.x * 0.28, 2, delta)
    if (!reducedMotion) {
      blades.current.rotation.z = state.clock.elapsedTime * 0.12
    }
    group.current.scale.setScalar(scale * 0.74 + 0.14)
  })

  return (
    <group ref={group} position={[0.0, 0.1, 1.2]}>
      {/* outer ring */}
      <mesh>
        <torusGeometry args={[0.78, 0.012, 18, 96]} />
        <meshStandardMaterial color="#2b323c" roughness={0.3} metalness={0.8} />
      </mesh>
      {/* inner ring */}
      <mesh>
        <torusGeometry args={[0.7, 0.009, 16, 96]} />
        <meshStandardMaterial color="#2e63e0" roughness={0.3} metalness={0.4} emissive="#2e63e0" emissiveIntensity={0.35} />
      </mesh>
      {/* iris blades */}
      <group ref={blades}>
        {Array.from({ length: 6 }).map((_, index) => {
          const angle = (index / 6) * Math.PI * 2
          return (
            <mesh
              key={index}
              position={[Math.cos(angle) * 0.41, Math.sin(angle) * 0.41, 0]}
              rotation={[0, 0, angle + 0.6]}
            >
              <planeGeometry args={[0.42, 0.115]} />
              <meshStandardMaterial
                color="#f4f7fe"
                roughness={0.4}
                metalness={0.15}
                transparent
                opacity={0.45}
                side={THREE.DoubleSide}
              />
            </mesh>
          )
        })}
      </group>
      {/* glass pupil */}
      <mesh>
        <circleGeometry args={[0.44, 64]} />
        <meshBasicMaterial color="#dbe7fb" transparent opacity={0.35} depthWrite={false} />
      </mesh>
      {/* focus ticks */}
      {Array.from({ length: 24 }).map((_, index) => {
        const angle = (index / 24) * Math.PI * 2
        const inner = 0.845
        const outer = index % 6 === 0 ? 0.95 : 0.895
        return (
          <Line
            key={index}
            points={[
              [Math.cos(angle) * inner, Math.sin(angle) * inner, 0],
              [Math.cos(angle) * outer, Math.sin(angle) * outer, 0],
            ]}
            color={index % 6 === 0 ? '#2e63e0' : '#b3b9c2'}
            lineWidth={index % 6 === 0 ? 1.2 : 0.8}
            transparent
            opacity={index % 6 === 0 ? 0.8 : 0.42}
          />
        )
      })}
    </group>
  )
}

function ChunkNetwork({
  reducedMotion,
  onHover,
}: {
  reducedMotion: boolean
  onHover: (node: NodeSpec | null) => void
}) {
  const group = useRef<THREE.Group>(null)
  const [hovered, setHovered] = useState<number | null>(null)

  useFrame((state, delta) => {
    if (!group.current) return
    const { pointer } = state
    group.current.rotation.y = damp(group.current.rotation.y, pointer.x * 0.16, 2.2, delta)
    group.current.rotation.x = damp(group.current.rotation.x, -pointer.y * 0.1, 2.2, delta)
    group.current.children.forEach((child, index) => {
      if (index < NODES.length) {
        const pulse = reducedMotion
          ? 1
          : 1 + Math.sin(state.clock.elapsedTime * 2 + index * 1.4) * 0.12
        child.scale.setScalar((hovered === index ? 1.7 : 1) * pulse)
      }
    })
  })

  return (
    <group ref={group} position={[0, 0, 1.05]}>
      {NODES.map((node, index) => {
        const color = node.kind === 'visual' ? VISUAL_NODE_COLOR : TEXT_NODE_COLOR
        return (
          <group key={node.label} position={node.position}>
            <Line
              points={[
                [0, 0, 0],
                [-node.position[0] * 0.45, -node.position[1] * 0.45, -0.15],
              ]}
              color={color}
              lineWidth={1}
              dashed
              dashSize={0.07}
              gapSize={0.06}
              transparent
              opacity={0.45}
            />
            <mesh
              onPointerOver={(event) => {
                event.stopPropagation()
                setHovered(index)
                onHover(node)
                document.body.style.cursor = 'pointer'
              }}
              onPointerOut={() => {
                setHovered(null)
                onHover(null)
                document.body.style.cursor = ''
              }}
            >
              <sphereGeometry args={[0.052, 20, 20]} />
              <meshStandardMaterial
                color={color}
                emissive={color}
                emissiveIntensity={hovered === index ? 1.4 : 0.7}
                roughness={0.3}
              />
            </mesh>
            <mesh visible={false}>
              <sphereGeometry args={[0.18, 10, 10]} />
            </mesh>
          </group>
        )
      })}
    </group>
  )
}

function Particles({ reducedMotion }: { reducedMotion: boolean }) {
  const count = 140
  const points = useRef<THREE.Points>(null)
  const positions = useMemo(() => {
    const array = new Float32Array(count * 3)
    for (let i = 0; i < count; i += 1) {
      array[i * 3] = (Math.random() - 0.5) * 10
      array[i * 3 + 1] = (Math.random() - 0.5) * 6.5
      array[i * 3 + 2] = (Math.random() - 0.5) * 3 - 2.2
    }
    return array
  }, [])

  useFrame((state) => {
    if (!points.current || reducedMotion) return
    points.current.rotation.y = state.clock.elapsedTime * 0.018
    points.current.position.y = Math.sin(state.clock.elapsedTime * 0.2) * 0.1
  })

  return (
    <points ref={points}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial
        size={0.016}
        color="#98a0ac"
        transparent
        opacity={0.45}
        sizeAttenuation
        depthWrite={false}
      />
    </points>
  )
}

function Rig({ reducedMotion }: { reducedMotion: boolean }) {
  const group = useRef<THREE.Group>(null)
  useFrame((state, delta) => {
    if (!group.current) return
    const { pointer } = state
    group.current.rotation.y = damp(group.current.rotation.y, pointer.x * 0.1, 1.6, delta)
    group.current.rotation.x = damp(group.current.rotation.x, -pointer.y * 0.07, 1.6, delta)
  })
  return (
    <group ref={group}>
      {[2, 1, 0].map((index) => (
        <Sheet key={index} index={index} total={3} reducedMotion={reducedMotion} />
      ))}
      <mesh position={[0.05, -1.48, -0.5]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[3.0, 0.9]} />
        <meshBasicMaterial color="#8b90a0" transparent opacity={0.16} depthWrite={false} />
      </mesh>
      <ScanBand reducedMotion={reducedMotion} />
      <Aperture reducedMotion={reducedMotion} />
    </group>
  )
}

export interface DocumentCoreProps {
  onNodeHover?: (node: NodeSpec | null) => void
  className?: string
  quality?: 'high' | 'low'
}

export function DocumentCoreScene({ onNodeHover, quality = 'high' }: DocumentCoreProps) {
  const reducedMotion = useReducedMotion()

  return (
    <Canvas
      className="!absolute inset-0"
      dpr={quality === 'high' ? [1, 1.8] : [0.75, 1.1]}
      flat
      gl={{ antialias: quality === 'high', alpha: true, powerPreference: 'high-performance' }}
      camera={{ position: [0, 0, 6.2], fov: 42 }}
      onPointerMissed={() => onNodeHover?.(null)}
    >
      <ambientLight intensity={0.95} />
      <directionalLight position={[3.2, 4.2, 5]} intensity={1.45} color="#ffffff" />
      <directionalLight position={[-4, -2, 2]} intensity={0.55} color="#cfe0ff" />
      <pointLight position={[0, 0, 3]} intensity={4} color="#cfe0ff" distance={7} decay={2} />
      <Rig reducedMotion={reducedMotion} />
      <ChunkNetwork reducedMotion={reducedMotion} onHover={(node) => onNodeHover?.(node)} />
      <Particles reducedMotion={reducedMotion} />
    </Canvas>
  )
}

export { NODES }
