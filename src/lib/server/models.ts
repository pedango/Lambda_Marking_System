export type Role = 'annotator' | 'reviewer' | 'supervisor';

export interface User {
	id: string;
	email: string;
	name: string;
	role: Role;
}

export interface PdfSet {
	id: string;
	name: string;
	totalFiles: number;
}

export interface PdfFile {
	id: string;
	setId: string;
	name: string;
	storageKey: string;
}

export interface Assignment {
	id: string;
	userId: string;
	setId: string;
	role: 'annotator' | 'reviewer' | 'supervisor';
	completedCount: number;
	inProgressCount: number;
	notStartedCount: number;
}

export interface ServerAnnotation {
	id: string;
	pdfFileId: string;
	pageNumber: number;
	kind: string;
	payload: any;
	createdBy: string;
	createdAt: string;
	updatedAt?: string;
}

// Simple in-memory store for now. Replace with a real database.
export const db = {
	users: new Map<string, User>(),
	pdfSets: new Map<string, PdfSet>(),
	pdfFiles: new Map<string, PdfFile>(),
	assignments: new Map<string, Assignment>(),
	annotations: new Map<string, ServerAnnotation>()
};
