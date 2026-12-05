/**
 * 文档模型核心类型
 * 设计来源：03-白板前端 §4.1-4.3
 *
 * 层级：Document → Page[] → Block[]
 * ID 格式：
 *   Document : doc-YYYYMMDD-NNNN
 *   Page     : page-NNN
 *   Block    : obj-YYYYMMDD-NNNN
 */

// =============== 通用 Block 基类 ===============

export type BlockType =
  | 'background'
  | 'rect'
  | 'ellipse'
  | 'triangle'
  | 'polygon'
  | 'line'
  | 'arrow'
  | 'curve'
  | 'freehand'
  | 'text'
  | 'image'
  | 'video'
  | 'audio'
  | 'table'
  | 'formula'
  | 'mindmap'
  | 'import-group'
  | `plugin:${string}`;

export interface BlockMetadata {
  createdAt: string;       // ISO 8601
  createdBy: string;
  tags: string[];
}

export interface BaseBlock {
  id: string;              // obj-YYYYMMDD-NNNN
  type: BlockType;
  z: number;               // z-order
  visible: boolean;
  locked: boolean;
  metadata: BlockMetadata;
}

// =============== 各 Block 具体属性 ===============

export interface RectBlock extends BaseBlock {
  type: 'rect';
  x: number; y: number;
  width: number; height: number;
  fillColor: string;
  strokeColor: string;
  strokeWidth: number;
  cornerRadius?: number;
  opacity?: number;
  rotation?: number;
}

export interface EllipseBlock extends BaseBlock {
  type: 'ellipse';
  cx: number; cy: number;
  rx: number; ry: number;
  fillColor: string;
  strokeColor: string;
  strokeWidth: number;
  opacity?: number;
  rotation?: number;
}

export interface PolygonBlock extends BaseBlock {
  type: 'polygon' | 'triangle' | 'line' | 'arrow';
  points: [number, number][];
  fillColor?: string;
  strokeColor: string;
  strokeWidth: number;
  arrowStart?: boolean;
  arrowEnd?: boolean;
  dash?: number[];
  closed?: boolean;
  rotation?: number;
}

export interface CurveBlock extends BaseBlock {
  type: 'curve';
  points: [number, number][];
  strokeColor: string;
  strokeWidth: number;
  dash?: number[];
}

/** 笔迹（自由曲线） */
export interface FreehandBlock extends BaseBlock {
  type: 'freehand';
  /** [timestamp, x, y, pressure] */
  samples: [number, number, number, number][];
  strokeColor: string;
  strokeWidth: number;
  /** 是否已平滑 */
  smoothed?: boolean;
}

export interface TextBlock extends BaseBlock {
  type: 'text';
  x: number; y: number;
  width: number; height: number;
  content: RichTextBlock[];
  fontFamilies?: string[];
  fontSizes?: number[];
  colors?: string[];
  lineHeight?: number;
  alignment?: 'left' | 'center' | 'right';
}

export interface RichTextBlock {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  color?: string;
  fontSize?: number;
  fontFamily?: string;
}

export interface ImageBlock extends BaseBlock {
  type: 'image';
  x: number; y: number;
  width: number; height: number;
  assetId: string;
  opacity?: number;
  cropRect?: { x: number; y: number; w: number; h: number };
  rotation?: number;
}

export interface VideoBlock extends BaseBlock {
  type: 'video';
  x: number; y: number;
  width: number; height: number;
  assetId: string;
  loop?: boolean;
  autoplay?: boolean;
  posterImage?: string;
}

export interface AudioBlock extends BaseBlock {
  type: 'audio';
  x: number; y: number;
  assetId: string;
  loop?: boolean;
  autoPlay?: boolean;
}

export interface TableBlock extends BaseBlock {
  type: 'table';
  x: number; y: number;
  rows: number; cols: number;
  cells: TableCell[][];
  columnWidths?: number[];
  rowHeights?: number[];
  borderStyle?: string;
}

export interface TableCell {
  content: string;
  style?: { bold?: boolean; color?: string; background?: string };
}

export interface FormulaBlock extends BaseBlock {
  type: 'formula';
  x: number; y: number;
  latex: string;
  fontSize?: number;
  color?: string;
}

export interface MindMapBlock extends BaseBlock {
  type: 'mindmap';
  x: number; y: number;
  rootNode: MindMapNode;
  layout?: 'radial' | 'logical' | 'tree';
  theme?: string;
  collapsedNodes?: string[];
}

export interface MindMapNode {
  id: string;
  text: string;
  children?: MindMapNode[];
}

export interface ImportGroupBlock extends BaseBlock {
  type: 'import-group';
  children: Block[];
  bounds: { x: number; y: number; w: number; h: number };
  sourceFormat?: 'pdf' | 'pptx' | 'docx' | 'html';
  sourcePath?: string;
}

export interface BackgroundBlock extends BaseBlock {
  type: 'background';
  kind: 'solid' | 'gradient' | 'image' | 'grid' | 'checker';
  color?: string;
  gradient?: { stops: Array<{ offset: number; color: string }> };
  imageId?: string;
  gridSize?: number;
  lineWidth?: number;
}

export interface PluginBlock extends BaseBlock {
  type: `plugin:${string}`;
  [key: string]: unknown; // 插件自行扩展
}

// =============== 联合类型 ===============

export type Block =
  | BackgroundBlock
  | RectBlock
  | EllipseBlock
  | PolygonBlock
  | CurveBlock
  | FreehandBlock
  | TextBlock
  | ImageBlock
  | VideoBlock
  | AudioBlock
  | TableBlock
  | FormulaBlock
  | MindMapBlock
  | ImportGroupBlock
  | PluginBlock;

// =============== Page + Document ===============

export interface Page {
  id: string;           // page-NNN
  width: number;        // 默认 1920
  height: number;       // 默认 1080
  background: BackgroundBlock;
  objects: Block[];     // 按 z-order 排序
}

export interface Document {
  id: string;           // doc-YYYYMMDD-NNNN
  title: string;
  version: number;
  schemaVersion: 1;
  createdAt: string;    // ISO 8601
  updatedAt: string;    // ISO 8601
  pages: Page[];
  assetRefs: string[];
}

// =============== 默认尺寸 ===============

export const DEFAULT_PAGE_WIDTH = 1920;
export const DEFAULT_PAGE_HEIGHT = 1080;
export const SCHEMA_VERSION = 1;
