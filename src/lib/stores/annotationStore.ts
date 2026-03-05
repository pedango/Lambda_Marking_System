import { writable, derived } from 'svelte/store';
import {
	pdfState,
	drawingPaths,
	textAnnotations,
	stickyNoteAnnotations,
	arrowAnnotations,
	stampAnnotations,
	type DrawingPath,
	type TextAnnotation,
	type StickyNoteAnnotation,
	type ArrowAnnotation,
	type StampAnnotation
} from './drawingStore';

export type AnnotationKind =
	| 'freehand'
	| 'highlight'
	| 'underline'
	| 'strikethrough'
	| 'text'
	| 'sticky-note'
	| 'arrow'
	| 'stamp'
	| 'shape-rect'
	| 'shape-circle';

export interface AnnotationMetadata {
	comment?: string;
	audioUrl?: string;
	linkUrl?: string;
	createdByUserId?: string;
	createdAt?: string;
	updatedAt?: string;
}

export interface BaseAnnotationRef {
	id: string;
	pageNumber: number;
	kind: AnnotationKind;
	relativeX: number;
	relativeY: number;
	relativeWidth?: number;
	relativeHeight?: number;
	source: 'drawing' | 'text' | 'sticky-note' | 'arrow' | 'stamp';
}

export interface RichAnnotation extends BaseAnnotationRef {
	metadata: AnnotationMetadata;
}

export const annotationMetadata = writable<Map<string, AnnotationMetadata>>(new Map());

export interface ToolPreferences {
	highlightColor: string;
	underlineColor: string;
	underlineStyle: 'solid' | 'wavy';
	textFontSize: number;
	textFontFamily: string;
	shapeStrokeColor: string;
	shapeFillColor: string;
}

export const toolPreferences = writable<ToolPreferences>({
	highlightColor: '#FFEB3B',
	underlineColor: '#3B82F6',
	underlineStyle: 'solid',
	textFontSize: 18,
	textFontFamily: 'Inter, system-ui, sans-serif',
	shapeStrokeColor: '#EF4444',
	shapeFillColor: 'rgba(239,68,68,0.1)'
});

export type AnnotationActionType = 'add' | 'update' | 'delete';

export interface AnnotationAction {
	id: string;
	annotationId: string;
	type: AnnotationActionType;
	pageNumber: number;
	kind: AnnotationKind;
	timestamp: string;
	summary: string;
}

export const annotationHistory = writable<AnnotationAction[]>([]);

export function recordAnnotationAction(action: Omit<AnnotationAction, 'id' | 'timestamp'>) {
	annotationHistory.update((list) => [
		...list,
		{
			...action,
			id: crypto.randomUUID(),
			timestamp: new Date().toISOString()
		}
	]);
}

export const allAnnotations = derived(
	[drawingPaths, textAnnotations, stickyNoteAnnotations, arrowAnnotations, stampAnnotations, annotationMetadata],
	([
		$drawingPaths,
		$textAnnotations,
		$stickyNotes,
		$arrows,
		$stamps,
		$metadata
	]): RichAnnotation[] => {
		const result: RichAnnotation[] = [];

		$drawingPaths.forEach((paths, page) => {
			paths.forEach((p: DrawingPath & { id?: string }) => {
				const id = p.id ?? `${page}-path-${Math.random().toString(36).slice(2)}`;
				const first = p.points[0];
				const ma = $metadata.get(id) ?? {};
				result.push({
					id,
					pageNumber: page,
					kind: p.tool === 'highlight' ? 'highlight' : 'freehand',
					relativeX: first?.relativeX ?? 0,
					relativeY: first?.relativeY ?? 0,
					source: 'drawing',
					metadata: ma
				});
			});
		});

		$textAnnotations.forEach((list, page) => {
			list.forEach((t: TextAnnotation) => {
				const ma = $metadata.get(t.id) ?? {};
				result.push({
					id: t.id,
					pageNumber: page,
					kind: 'text',
					relativeX: t.relativeX,
					relativeY: t.relativeY,
					relativeWidth: t.relativeWidth,
					relativeHeight: t.relativeHeight,
					source: 'text',
					metadata: ma
				});
			});
		});

		$stickyNotes.forEach((list, page) => {
			list.forEach((n: StickyNoteAnnotation) => {
				const ma = $metadata.get(n.id) ?? {};
				result.push({
					id: n.id,
					pageNumber: page,
					kind: 'sticky-note',
					relativeX: n.relativeX,
					relativeY: n.relativeY,
					relativeWidth: n.relativeWidth,
					relativeHeight: n.relativeHeight,
					source: 'sticky-note',
					metadata: ma
				});
			});
		});

		$arrows.forEach((list, page) => {
			list.forEach((a: ArrowAnnotation) => {
				const id = a.id;
				const ma = $metadata.get(id) ?? {};
				result.push({
					id,
					pageNumber: page,
					kind: 'arrow',
					relativeX: a.relativeX2,
					relativeY: a.relativeY2,
					source: 'arrow',
					metadata: ma
				});
			});
		});

		$stamps.forEach((list, page) => {
			list.forEach((s: StampAnnotation) => {
				const id = s.id;
				const ma = $metadata.get(id) ?? {};
				result.push({
					id,
					pageNumber: page,
					kind: 'stamp',
					relativeX: s.relativeX,
					relativeY: s.relativeY,
					source: 'stamp',
					metadata: ma
				});
			});
		});

		return result;
	}
);
