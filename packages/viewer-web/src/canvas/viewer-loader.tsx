/**
 * 显示三维视口等待首帧时的立方体动画
 * 最后修改时间：2026-12-07；Edit By 性感蟑螂-Sliye
 */

/* 从下到上排列六个方块，各自指定正面、顶面、侧面颜色和动画起始偏移 */
const cubes = [
  'mt-[6.25em] text-(color:--editor-loader-1) before:text-(color:--editor-loader-1-top) after:text-(color:--editor-loader-1-side) [--cube-delay:-1.2s]',
  'mt-[3.125em] text-(color:--editor-loader-2) before:text-(color:--editor-loader-2-top) after:text-(color:--editor-loader-2-side) [--cube-delay:-1s]',
  'mt-0 text-(color:--editor-loader-3) before:text-(color:--editor-loader-3-top) after:text-(color:--editor-loader-3-side) [--cube-delay:-0.8s]',
  '-mt-[3.125em] text-(color:--editor-loader-4) before:text-(color:--editor-loader-4-top) after:text-(color:--editor-loader-4-side) [--cube-delay:-0.6s]',
  '-mt-[6.25em] text-(color:--editor-loader-5) before:text-(color:--editor-loader-5-top) after:text-(color:--editor-loader-5-side) [--cube-delay:-0.4s]',
  '-mt-[9.375em] text-(color:--editor-loader-6) before:text-(color:--editor-loader-6-top) after:text-(color:--editor-loader-6-side) [--cube-delay:-0.2s]',
]

/* 在当前视口中心显示加载状态，两个伪元素分别绘制顶面和侧面 */
const Loader = () => {
  return (
    <div
      role="status"
      aria-label="正在加载三维场景"
      className="pointer-events-none absolute top-1/2 left-1/2 transform-3d [transform:rotateX(-35deg)_rotateY(-45deg)_translateZ(1.5625em)]"
    >
      {cubes.map(
        /* cube 提供当前方块的位置、三面配色与缩放相位 */
        (cube) => (
          <div
            key={cube}
            className={`absolute top-1/2 left-1/2 -ml-[1.5625em] size-[3.125em] origin-[50%_50%_-1.5625em] transform-3d bg-current shadow-[0_0_0.125em_currentColor] motion-safe:animate-[viewer-cube_0.6s_cubic-bezier(0.45,0.03,0.51,0.95)_var(--cube-delay)_infinite_alternate]
              before:absolute before:bottom-full before:left-0 before:size-full before:origin-bottom-left before:rotate-x-90 before:bg-current before:[box-shadow:inherit]
              after:absolute after:top-0 after:left-full after:size-full after:origin-bottom-left after:rotate-y-90 after:bg-current after:[box-shadow:inherit] ${cube}`}
          />
        ),
      )}
    </div>
  )
}

export default Loader
