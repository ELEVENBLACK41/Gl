"use client";

import { OrbitControls } from "@react-three/drei/core/OrbitControls";
import { Canvas } from "@react-three/fiber";

interface ViewerProps {
  referenceOrigin: [number, number, number];
  referenceRotation: number;
}

/* 以 referenceOrigin 为网格和相机的参考原点，按 referenceRotation 绕 Y 轴旋转网格 */
export function Viewer({ referenceOrigin, referenceRotation }: ViewerProps) {
  const [x, y, z] = referenceOrigin;

  return (
    <Canvas
      frameloop="demand"
      dpr={[1, 2]}
      camera={{ position: [x + 4, y + 3, z + 5], fov: 45, near: 0.1, far: 100 }}
      fallback={<p>当前浏览器无法显示三维场景，请启用 WebGL。</p>}
    >
      <color attach="background" args={["#edf1f4"]} />
      <gridHelper
        position={referenceOrigin}
        rotation={[0, referenceRotation, 0]}
        args={[20, 20, "#9aaab8", "#cdd6de"]}
      />

      {/* 以参考面为观察中心，限制距离和俯仰角 */}
      <OrbitControls
        makeDefault
        target={referenceOrigin}
        enablePan={true}
        minDistance={2}
        maxDistance={50}
        maxPolarAngle={Math.PI / 2 - 0.05}
      />
    </Canvas>
  );
}
