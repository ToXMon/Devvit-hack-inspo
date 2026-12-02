import * as Phaser from 'phaser';
import { AUTO, Game as PhaserGame } from 'phaser';
import { Game } from './scenes/Game';

const config: Phaser.Types.Core.GameConfig = {
  type: AUTO,
  parent: 'game-container',
  backgroundColor: '#070a17',
  scale: {
    mode: Phaser.Scale.RESIZE,
    autoCenter: Phaser.Scale.CENTER_BOTH,
    width: 420,
    height: 760,
  },
  scene: [Game],
};

document.addEventListener('DOMContentLoaded', () => {
  new PhaserGame({ ...config, parent: 'game-container' });
});
