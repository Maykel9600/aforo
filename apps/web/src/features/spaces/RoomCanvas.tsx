import { Component, lazy, Suspense, type ComponentProps, type ReactNode } from 'react';

const RoomScene = lazy(() =>
  import('../../scene/RoomScene.js').then((module) => ({ default: module.RoomScene })),
);

let webgl: boolean | undefined;
export function supportsWebGL(): boolean {
  webgl ??= (() => {
    const context = document.createElement('canvas').getContext('webgl2');
    context?.getExtension('WEBGL_lose_context')?.loseContext();
    return context !== null;
  })();
  return webgl;
}

class SceneBoundary extends Component<
  { onError: () => void; fallback: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch() {
    this.props.onError();
  }
  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** La escena 3D. Mientras llega, o si falla, se ve `fallback`. */
export function RoomCanvas({
  fallback,
  onFail,
  ...scene
}: Omit<ComponentProps<typeof RoomScene>, 'onContextLost'> & {
  fallback: ReactNode;
  onFail: () => void;
}) {
  return (
    <SceneBoundary fallback={fallback} onError={onFail}>
      <Suspense fallback={fallback}>
        <RoomScene {...scene} onContextLost={onFail} />
      </Suspense>
    </SceneBoundary>
  );
}
