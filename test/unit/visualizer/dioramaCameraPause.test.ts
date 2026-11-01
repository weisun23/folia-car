// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { motionValue } from 'framer-motion';
import * as THREE from 'three';
import CameraRig from '@/components/visualizer/diorama/CameraRig';
import { appendSegment, createSequencerState } from '@/components/visualizer/diorama/dioramaSequencer';
import { resolveDioramaMotionParams } from '@/components/visualizer/diorama/cameraPath';
import { DEFAULT_DIORAMA_TUNING, type Line } from '@/types';

// 使用真实 Three 相机和现有镜头计算，检查按需静止画面不会停在尚未到位的 SmoothDamp 姿态。
const fiber = vi.hoisted(() => ({ frame: null as null | ((state: unknown, delta: number) => void) }));
vi.mock('@react-three/fiber', () => ({ useFrame: (frame: (state: unknown, delta: number) => void) => { fiber.frame = frame; } }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let cameraProps: React.ComponentProps<typeof CameraRig>;
const currentTime = motionValue(2);
const sequencer = createSequencerState();
const lines: Line[] = [{ startTime: 0, endTime: 20, fullText: '镜台镜头', words: [{ text: '镜台', startTime: 0, endTime: 10 }, { text: '镜头', startTime: 10, endTime: 20 }] }];
appendSegment(sequencer, { seed: 'camera-pause', lines, round: 0, placementOrigin: { x: 0, y: 0, z: 0 } });

const mount = (paused: boolean) => {
    act(() => root?.unmount());
    root = createRoot(document.createElement('div'));
    cameraProps = { currentTime, sequencer, globalIndex: 0, activeLineWidthRef: { current: 8 }, motion: resolveDioramaMotionParams(DEFAULT_DIORAMA_TUNING, 'normal'), transitionEpoch: 0, paused };
    act(() => root!.render(React.createElement(CameraRig, cameraProps)));
    return { camera: new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 2000), clock: { elapsedTime: 0 } };
};
const step = (state: ReturnType<typeof mount>, count = 1) => {
    for (let i = 0; i < count; i += 1) {
        state.clock.elapsedTime += 1 / 30;
        fiber.frame!(state, 1 / 30);
    }
};
afterEach(() => { act(() => root?.unmount()); root = null; });

describe('镜台静止相机', () => {
    it('初始暂停的一帧就能得到完整构图，不依赖持续绘制才能到位', () => {
        currentTime.set(2);
        const reference = mount(false);
        step(reference, 600);
        const paused = mount(true);
        step(paused);
        expect(paused.camera.position.distanceTo(reference.camera.position)).toBeLessThan(0.001);
        expect(paused.camera.quaternion.angleTo(reference.camera.quaternion)).toBeLessThan(0.001);
    });

    it('暂停后 Seek 在单帧内对齐当前目标，再次刷新相同时间不会移动镜头', () => {
        currentTime.set(10);
        const reference = mount(false);
        step(reference, 600);
        currentTime.set(2);
        const paused = mount(true);
        step(paused);
        currentTime.set(10);
        step(paused);
        expect(paused.camera.position.distanceTo(reference.camera.position)).toBeLessThan(0.001);
        expect(paused.camera.quaternion.angleTo(reference.camera.quaternion)).toBeLessThan(0.001);
        const held = paused.camera.position.clone();
        step(paused);
        expect(paused.camera.position.distanceTo(held)).toBeLessThan(0.001);
    });

    it('暂停调运镜参数、字号宽度与窗口比例，时间不变也在刷新帧直接完成构图', () => {
        currentTime.set(2);
        const changedMotion = resolveDioramaMotionParams({ ...DEFAULT_DIORAMA_TUNING, motionAmount: 1.5 }, 'chaotic');
        const reference = mount(false);
        reference.camera.aspect = 0.6;
        cameraProps = { ...cameraProps, motion: changedMotion, activeLineWidthRef: { current: 2 } };
        act(() => root!.render(React.createElement(CameraRig, cameraProps)));
        step(reference, 600);
        const paused = mount(true);
        step(paused);
        paused.camera.aspect = 0.6;
        cameraProps = { ...cameraProps, motion: changedMotion, activeLineWidthRef: { current: 2 } };
        act(() => root!.render(React.createElement(CameraRig, cameraProps)));
        step(paused);
        expect(paused.camera.position.distanceTo(reference.camera.position)).toBeLessThan(0.001);
        expect(paused.camera.quaternion.angleTo(reference.camera.quaternion)).toBeLessThan(0.001);
    });

    it('普通播放转暂停的小幅时钟推进不会把镜头突然跳到目标位置', () => {
        currentTime.set(2);
        const reference = mount(false);
        step(reference, 3);
        currentTime.set(2.03);
        step(reference);
        currentTime.set(2);
        const paused = mount(false);
        step(paused, 3);
        currentTime.set(2.03);
        cameraProps = { ...cameraProps, paused: true };
        act(() => root!.render(React.createElement(CameraRig, cameraProps)));
        step(paused);
        expect(paused.camera.position.distanceTo(reference.camera.position)).toBeLessThan(0.001);
        expect(paused.camera.quaternion.angleTo(reference.camera.quaternion)).toBeLessThan(0.001);
    });
});
