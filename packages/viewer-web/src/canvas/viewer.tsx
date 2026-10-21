"use client";

import { OrbitControls } from "@react-three/drei/core/OrbitControls";
import { Canvas } from "@react-three/fiber";

/* 渲染基础三维视口，提供相机、灯光、示例立方体和旋转缩放控制。 */
export function Viewer() {
  return (
    <Canvas
      shadows="percentage"
      frameloop="demand"
      dpr={[1, 2]}
      camera={{ position: [4, 3, 5], fov: 45, near: 0.1, far: 100 }}
      fallback={<p>当前浏览器无法显示三维场景，请启用 WebGL。</p>}
    >
      <color attach="background" args={["#edf1f4"]} />
      <ambientLight intensity={0.8} />
      <directionalLight
        castShadow
        position={[4, 8, 5]}
        intensity={2.5}
        shadow-mapSize={[3840, 3840]}
        shadow-normalBias={0.02}
      />

      {/* 内部单位按米理解：立方体边长 1，中心抬高 0.5，使底面位于地面。 */}
      <mesh position={[0, 0.5, 0]} castShadow receiveShadow>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#457a97" roughness={0.75} />
      </mesh>

      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[200, 200]} />
        <meshStandardMaterial color="#edf1f4" roughness={1} />
      </mesh>
      <gridHelper
        position={[0, 0.002, 0]}
        args={[20, 20, "#9aaab8", "#cdd6de"]}
      />

      {/* 围绕立方体观察，限制距离和俯仰角，保持视点位于地面上方。 */}
      <OrbitControls
        makeDefault
        target={[0, 0.5, 0]}
        enablePan={false}
        minDistance={2}
        maxDistance={16}
        maxPolarAngle={Math.PI / 2 - 0.05}
      />
    </Canvas>
  );
}
