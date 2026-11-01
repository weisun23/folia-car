// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, extend, type RootState } from '@react-three/fiber';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { motionValue } from 'framer-motion';
import * as THREE from 'three';
import DioramaScene from '@/components/visualizer/diorama/DioramaScene';
import CameraRig from '@/components/visualizer/diorama/CameraRig';
import { appendSegment, createSequencerState } from '@/components/visualizer/diorama/dioramaSequencer';
import { resolveDioramaMotionParams } from '@/components/visualizer/diorama/cameraPath';
import { DEFAULT_DIORAMA_TUNING, type Theme } from '@/types';

// 使用真实 Fiber 场景、Three Fog 和 ShaderMaterial，仅替换无 GPU 环境中的 renderer 调用。
// 对齐浏览器的 ESM 入口，避免 Node 的 Fiber CJS 与源码 ESM 各持有一套 Three 类，破坏 instanceof。
vi.mock('@react-three/fiber', () => vi.importActual('@react-three/fiber/dist/react-three-fiber.esm.js'));
extend({ Group: THREE.Group, Mesh: THREE.Mesh, MeshBasicMaterial: THREE.MeshBasicMaterial, PlaneGeometry: THREE.PlaneGeometry, Points: THREE.Points });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot> | null = null;
let state: RootState;
let elapsed = 0;
let sequencer = createSequencerState();
const currentTime = motionValue(2);
const activeLineWidthRef = { current: 0 };
const motion = resolveDioramaMotionParams(DEFAULT_DIORAMA_TUNING, 'normal');
const bands = { bass: motionValue(0), lowMid: motionValue(0), mid: motionValue(0), vocal: motionValue(0), treble: motionValue(0), spectrum: motionValue(new Uint8Array()) };
const before: Theme = { name: 'before', fontStyle: 'sans', animationIntensity: 'normal', primaryColor: '#ffffff', accentColor: '#ffffff', secondaryColor: '#ffffff', backgroundColor: '#000000' };
const after: Theme = { ...before, name: 'after', primaryColor: '#aaffff', accentColor: '#ffffaa', secondaryColor: '#ffaaff', backgroundColor: '#050505' };

const show = async (theme: Theme, still: { paused?: boolean; staticMode?: boolean }, withCamera = false, globalIndex = 0) => {
    if (!root) {
        elapsed = 0;
        activeLineWidthRef.current = 0;
        sequencer = createSequencerState();
        const lines = withCamera ? [
            { startTime: 0, endTime: 10, fullText: '镜台', words: [{ text: '镜台', startTime: 0, endTime: 10 }] },
            { startTime: 10, endTime: 20, fullText: '这是很长很长的镜台歌词', words: [{ text: '这是很长很长的镜台歌词', startTime: 10, endTime: 20 }] },
        ] : [{ startTime: 0, endTime: 20, fullText: '', words: [] }];
        appendSegment(sequencer, { seed: 'theme-pause', round: 0, placementOrigin: { x: 0, y: 0, z: 0 }, lines });
        const canvas = document.createElement('canvas');
        root = createRoot(canvas);
        const renderer = { render() {}, setPixelRatio() {}, setSize() {}, getDrawingBufferSize: (size: THREE.Vector2) => size.set(1280, 720) } as unknown as THREE.WebGLRenderer;
        await root.configure({ gl: renderer, camera: new THREE.PerspectiveCamera(55, 16 / 9), size: { width: 1280, height: 720, top: 0, left: 0 }, frameloop: 'never' });
    }
    const props = {
        theme, sequencer, globalIndex, transitionOutgoingIndex: null, currentTime, activeLineWidthRef,
        audioPower: motionValue(0), audioBands: bands, motion,
        showLyrics: withCamera, showParticles: false, backgroundParticleCircumference: 1, backgroundParticleRadial: 1,
        geometryVisibility: { ...DEFAULT_DIORAMA_TUNING.geometryVisibility, enabled: true, mode: 'corridor' as const },
        particleDensity: 16, particleScale: 1, particleGlowEnabled: true, particleGlowIntensity: 1, lyricsFontScale: 1,
        glowIntensity: 0, soulIntensity: 0, soulActiveEnabled: false, gradientIntensity: 0, keywordColoringEnabled: false, ...still,
    };
    const camera = withCamera ? React.createElement(CameraRig, { currentTime, sequencer, globalIndex, activeLineWidthRef, motion, transitionEpoch: 0, ...still }) : null;
    await act(async () => { state = root!.render(React.createElement(React.Fragment, null, camera, React.createElement(DioramaScene, props))).getState(); });
};
const frame = () => {
    elapsed += 1 / 30;
    act(() => state.advance(elapsed));
};
const pointMaterials = () => {
    const result: THREE.ShaderMaterial[] = [];
    state.scene.traverse(object => {
        if (object instanceof THREE.Points && object.material instanceof THREE.ShaderMaterial) result.push(object.material);
    });
    return result;
};
const unmount = async () => { await act(async () => root?.unmount()); root = null; };
beforeEach(() => {
    currentTime.set(2);
    // 光栅边界给定确定性字宽，Scene 的真实排版、宽度发布及镜头调度均参与运行。
    const context = { font: '', measureText: (text: string) => ({ width: text.length * 64 }), save() {}, restore() {}, fillText() {} };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => context) as unknown as HTMLCanvasElement['getContext']);
});
afterEach(async () => { await unmount(); vi.restoreAllMocks(); });

describe('镜台静止场景调色', () => {
    it.each([{ paused: true }, { staticMode: true }])('静止参数 %o 切换主题，单帧雾色及点云／辉光材质完整到位', async still => {
        await show(before, still);
        frame();
        await show(after, still);
        frame();
        expect((state.scene.fog as THREE.Fog).color.getHexString()).toBe('050505');
        expect(pointMaterials()).toHaveLength(2);
        for (const material of pointMaterials()) {
            expect((material.uniforms.uPrimaryColor.value as THREE.Color).getHexString()).toBe('aaffff');
            expect((material.uniforms.uAccentColor.value as THREE.Color).getHexString()).toBe('ffffaa');
            expect((material.uniforms.uSecondaryColor.value as THREE.Color).getHexString()).toBe('ffaaff');
        }
    });

    it('正常播放切换主题仍渐变，保持原有颜色过渡', async () => {
        await show(before, {});
        frame();
        await show(after, {});
        frame();
        expect((state.scene.fog as THREE.Fog).color.getHexString()).not.toBe('050505');
        expect((pointMaterials()[0].uniforms.uPrimaryColor.value as THREE.Color).getHexString()).not.toBe('aaffff');
    });

    it('初始暂停与跨行 Seek 的首帧使用 Scene 最新字宽完成镜头构图', async () => {
        await show(before, {}, true);
        for (let i = 0; i < 600; i += 1) frame();
        const initialPosition = state.camera.position.clone();
        const initialOrientation = state.camera.quaternion.clone();
        currentTime.set(12);
        await show(before, {}, true, 1);
        for (let i = 0; i < 600; i += 1) frame();
        const seekPosition = state.camera.position.clone();
        const seekOrientation = state.camera.quaternion.clone();
        await unmount();
        currentTime.set(2);
        await show(before, { paused: true }, true);
        frame();
        expect(activeLineWidthRef.current).toBeGreaterThan(0);
        expect(state.camera.position.distanceTo(initialPosition)).toBeLessThan(0.001);
        expect(state.camera.quaternion.angleTo(initialOrientation)).toBeLessThan(0.001);
        currentTime.set(12);
        await show(before, { paused: true }, true, 1);
        frame();
        expect(state.camera.position.distanceTo(seekPosition)).toBeLessThan(0.001);
        expect(state.camera.quaternion.angleTo(seekOrientation)).toBeLessThan(0.001);
    });
});
