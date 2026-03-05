<script lang="ts">
	import { createEventDispatcher, onMount } from 'svelte';
	import type { StickyNoteAnnotation, Point } from '$lib/stores/drawingStore';
	import {
		Mic,
		Square,
		Link2,
		PenTool,
		ChevronDown,
		ChevronUp,
		Trash2,
		ExternalLink
	} from 'lucide-svelte';

	export let note: StickyNoteAnnotation;
	export let scale: number = 1; // Current PDF scale
	export let containerWidth: number = 0; // Actual displayed canvas width
	export let containerHeight: number = 0; // Actual displayed canvas height
	export let viewOnlyMode = false; // If true, disable all editing interactions

	const dispatch = createEventDispatcher<{
		update: StickyNoteAnnotation;
		delete: string;
	}>();

	let isEditing = false;
	let isDragging = false;
	let isResizing = false;
	let dragStartX = 0;
	let dragStartY = 0;
	let resizeStartX = 0;
	let resizeStartY = 0;
	let resizeStartWidth = 0;
	let resizeStartHeight = 0;
	let textareaRef: HTMLTextAreaElement;
	let noteElement: HTMLDivElement;

	// Rich Comment states
	let isCollapsed = note.isCollapsed ?? false;
	let isRecording = false;
	let mediaRecorder: MediaRecorder | null = null;
	let audioChunks: Blob[] = [];

	let isAddingLink = false;
	let linkInput = '';
	let showLinkPreview = false;

	let isHandwritingMode = false;
	let hwCanvas: HTMLCanvasElement;
	let hwCtx: CanvasRenderingContext2D | null = null;
	let isDrawingHw = false;
	let currentHwPath: Point[] = [];

	// Minimum dimensions
	const MIN_WIDTH = 200;
	const MIN_HEIGHT = 150;
	const MAX_WIDTH = 500;
	const MAX_HEIGHT = 600;

	// Display position and size variables
	let displayX: number = 0;
	let displayY: number = 0;
	let displayWidth: number = 0;
	let displayHeight: number = 0;

	// Calculate display position and size
	// The container dimensions should already be scaled (viewport.width at current scale)
	// Notes are stored at base scale (scale 1.0), need to scale up for display
	$: if (containerWidth > 0 && containerHeight > 0 && scale > 0) {
		// Since containerWidth/Height are the actual displayed dimensions (already at current scale),
		// we need to be careful about how we calculate positions

		// Method 1: If we have absolute coordinates, use them directly
		if (note.x !== undefined && note.y !== undefined) {
			// These are stored at base scale, multiply by current scale
			displayX = note.x * scale;
			displayY = note.y * scale;
		} else {
			// Method 2: Use relative coordinates
			// Container dimensions are already scaled, so use them directly
			//displayX = note.relativeX * containerWidth;
			//displayY = note.relativeY * containerHeight;
		}

		// Calculate display size
		if (note.width !== undefined && note.height !== undefined) {
			// Absolute dimensions stored at base scale
			displayWidth = note.width * scale;
			displayHeight = note.height * scale;
		} else {
			// Relative dimensions
			//displayWidth = note.relativeWidth * containerWidth;
			//displayHeight = note.relativeHeight * containerHeight;
		}

		// Debug log
		console.log('StickyNote display calc:', {
			containerDims: `${containerWidth}x${containerHeight}`,
			scale,
			stored: `pos(${note.x},${note.y}) size(${note.width}x${note.height})`,
			relative: `pos(${note.relativeX},${note.relativeY}) size(${note.relativeWidth}x${note.relativeHeight})`,
			display: `pos(${displayX.toFixed(2)},${displayY.toFixed(2)}) size(${displayWidth.toFixed(2)}x${displayHeight.toFixed(2)})`
		});
	}

	// Auto-resize textarea to fit content
	const autoResizeTextarea = () => {
		if (textareaRef) {
			textareaRef.style.height = 'auto';
			const scrollHeight = textareaRef.scrollHeight;
			const minHeight = 60; // Minimum textarea height
			textareaRef.style.height = `${Math.max(minHeight, scrollHeight)}px`;
		}
	};

	// Handle text changes
	const handleTextChange = (event: Event) => {
		if (viewOnlyMode) return; // Block text changes in view-only mode
		const target = event.target as HTMLTextAreaElement;
		const updatedNote: StickyNoteAnnotation = {
			...note,
			text: target.value
		};
		dispatch('update', updatedNote);
		autoResizeTextarea();
	};

	// Handle double-click to start editing
	const handleDoubleClick = () => {
		if (viewOnlyMode) return; // Disable editing in view-only mode
		isEditing = true;
		setTimeout(() => {
			if (textareaRef) {
				textareaRef.focus();
				textareaRef.select();
			}
		}, 0);
	};

	// Handle blur to stop editing
	const handleBlur = () => {
		isEditing = false;
	};

	// Handle key events
	const handleKeydown = (event: KeyboardEvent) => {
		if (event.key === 'Escape') {
			isEditing = false;
			if (textareaRef) {
				textareaRef.blur();
			}
		} else if (event.key === 'Enter' && event.ctrlKey) {
			isEditing = false;
			if (textareaRef) {
				textareaRef.blur();
			}
		}
	};

	// Handle mouse down for dragging
	const handleMouseDown = (event: MouseEvent) => {
		if (isEditing || viewOnlyMode) return; // Disable dragging in view-only mode

		event.preventDefault();
		event.stopPropagation();

		isDragging = true;
		dragStartX = event.clientX - displayX;
		dragStartY = event.clientY - displayY;

		document.addEventListener('mousemove', handleMouseMove);
		document.addEventListener('mouseup', handleMouseUp);
	};

	// Handle mouse move for dragging
	const handleMouseMove = (event: MouseEvent) => {
		if (isDragging) {
			// Calculate new display position
			const newDisplayX = event.clientX - dragStartX;
			const newDisplayY = event.clientY - dragStartY;

			// Convert display coordinates to base scale for storage
			const newX = newDisplayX / scale;
			const newY = newDisplayY / scale;

			// Constrain to container bounds (at base scale)
			const baseWidth = containerWidth / scale;
			const baseHeight = containerHeight / scale;
			const noteWidth = note.width || note.relativeWidth * baseWidth;
			const noteHeight = note.height || note.relativeHeight * baseHeight;
			const constrainedX = Math.max(0, Math.min(baseWidth - noteWidth, newX));
			const constrainedY = Math.max(0, Math.min(baseHeight - noteHeight, newY));

			const updatedNote: StickyNoteAnnotation = {
				...note,
				x: constrainedX, // Store at base scale
				y: constrainedY, // Store at base scale
				relativeX: constrainedX / baseWidth,
				relativeY: constrainedY / baseHeight
			};
			dispatch('update', updatedNote);
		} else if (isResizing) {
			const deltaX = event.clientX - resizeStartX;
			const deltaY = event.clientY - resizeStartY;

			// Calculate new dimensions at base scale
			const baseStartWidth = resizeStartWidth / scale;
			const baseStartHeight = resizeStartHeight / scale;
			const baseDeltaX = deltaX / scale;
			const baseDeltaY = deltaY / scale;

			// Ensure minimum size at base scale (not absolute minimum)
			const newWidth = Math.max(50, baseStartWidth + baseDeltaX);
			const newHeight = Math.max(40, baseStartHeight + baseDeltaY);

			const baseWidth = containerWidth / scale;
			const baseHeight = containerHeight / scale;

			// Calculate new font size with intelligent constraints
			// Use width-based scaling but cap it to ensure it fits within height
			const widthBasedSize = newWidth * 0.16;
			const heightConstraint = newHeight * 0.4; // Max 40% of height
			const maxFontSize = 32; // Absolute maximum font size
			const newFontSize = Math.max(8, Math.min(widthBasedSize, heightConstraint, maxFontSize));

			const updatedNote: StickyNoteAnnotation = {
				...note,
				width: newWidth, // Store at base scale
				height: newHeight, // Store at base scale
				fontSize: newFontSize, // Update font size proportionally
				relativeWidth: newWidth / baseWidth,
				relativeHeight: newHeight / baseHeight
			};
			dispatch('update', updatedNote);
		}
	};

	// Handle mouse up
	const handleMouseUp = () => {
		isDragging = false;
		isResizing = false;
		document.removeEventListener('mousemove', handleMouseMove);
		document.removeEventListener('mouseup', handleMouseUp);
	};

	// Handle resize handle mouse down
	const handleResizeMouseDown = (event: MouseEvent) => {
		if (viewOnlyMode) return; // Disable resizing in view-only mode
		event.preventDefault();
		event.stopPropagation();

		isResizing = true;
		resizeStartX = event.clientX;
		resizeStartY = event.clientY;
		resizeStartWidth = displayWidth;
		resizeStartHeight = displayHeight;

		document.addEventListener('mousemove', handleMouseMove);
		document.addEventListener('mouseup', handleMouseUp);
	};

	// Handle delete
	const handleDelete = () => {
		if (viewOnlyMode) return; // Disable delete in view-only mode
		dispatch('delete', note.id);
	};

	// Handle right-click context menu
	const handleContextMenu = (event: MouseEvent) => {
		// Just prevent default, don't delete on right click anymore
		event.preventDefault();
	};

	// --- Rich Comment Features ---

	const toggleCollapse = () => {
		isCollapsed = !isCollapsed;
		dispatch('update', { ...note, isCollapsed });
	};

	// Audio Recording
	const toggleRecording = async () => {
		if (viewOnlyMode) return;

		if (isRecording && mediaRecorder) {
			mediaRecorder.stop();
			isRecording = false;
			return;
		}

		try {
			const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
			mediaRecorder = new MediaRecorder(stream);
			audioChunks = [];

			mediaRecorder.ondataavailable = (e) => {
				if (e.data.size > 0) audioChunks.push(e.data);
			};

			mediaRecorder.onstop = () => {
				const audioBlob = new Blob(audioChunks, { type: 'audio/webm' });
				const audioUrl = URL.createObjectURL(audioBlob);

				// Stop all tracks
				stream.getTracks().forEach((track) => track.stop());

				dispatch('update', { ...note, audioUrl });
			};

			mediaRecorder.start();
			isRecording = true;
		} catch (err) {
			console.error('Error accessing microphone', err);
			alert('Could not access microphone.');
		}
	};

	const deleteAudio = () => {
		if (viewOnlyMode) return;
		const { audioUrl, ...rest } = note;
		dispatch('update', rest as StickyNoteAnnotation);
	};

	// Link binding
	const saveLink = () => {
		if (!linkInput.startsWith('http')) {
			linkInput = 'https://' + linkInput;
		}
		dispatch('update', { ...note, linkUrl: linkInput });
		isAddingLink = false;
		linkInput = '';
	};

	const removeLink = () => {
		if (viewOnlyMode) return;
		const { linkUrl, ...rest } = note;
		dispatch('update', rest as StickyNoteAnnotation);
	};

	// Handwriting logic
	const toggleHandwriting = () => {
		if (viewOnlyMode) return;
		isHandwritingMode = !isHandwritingMode;
		if (isHandwritingMode) {
			// Disable sticky note drag while handwriting
			isDragging = false;
			setTimeout(initHwCanvas, 50);
		}
	};

	const initHwCanvas = () => {
		if (!hwCanvas) return;
		hwCtx = hwCanvas.getContext('2d');
		if (!hwCtx) return;

		// Set proper canvas resolution
		hwCanvas.width = hwCanvas.clientWidth * 2;
		hwCanvas.height = hwCanvas.clientHeight * 2;
		hwCtx.scale(2, 2);

		hwCtx.lineCap = 'round';
		hwCtx.lineJoin = 'round';
		hwCtx.lineWidth = 2;
		hwCtx.strokeStyle = '#2563EB'; // Primary brand color

		redrawHandwriting();
	};

	const redrawHandwriting = () => {
		if (!hwCtx || !hwCanvas) return;
		hwCtx.clearRect(0, 0, hwCanvas.width, hwCanvas.height);
		if (!note.handwriting) return;

		note.handwriting.forEach((path) => {
			if (path.length === 0) return;
			hwCtx!.beginPath();
			hwCtx!.moveTo(path[0].x, path[0].y);
			for (let i = 1; i < path.length; i++) {
				hwCtx!.lineTo(path[i].x, path[i].y);
			}
			hwCtx!.stroke();
		});
	};

	const hwDown = (e: MouseEvent | TouchEvent) => {
		if (!isHandwritingMode || viewOnlyMode) return;
		e.stopPropagation(); // prevent sticky note from dragging
		isDrawingHw = true;

		const pos = getHwPos(e);
		currentHwPath = [pos];

		hwCtx!.beginPath();
		hwCtx!.moveTo(pos.x, pos.y);
	};

	const hwMove = (e: MouseEvent | TouchEvent) => {
		if (!isDrawingHw || !isHandwritingMode || viewOnlyMode) return;
		e.stopPropagation();

		const pos = getHwPos(e);
		currentHwPath.push(pos);

		hwCtx!.lineTo(pos.x, pos.y);
		hwCtx!.stroke();
	};

	const hwUp = (e: MouseEvent | TouchEvent) => {
		if (!isDrawingHw || !isHandwritingMode || viewOnlyMode) return;
		e.stopPropagation();
		isDrawingHw = false;

		const newHw = [...(note.handwriting || []), currentHwPath];
		dispatch('update', { ...note, handwriting: newHw });
	};

	const getHwPos = (e: MouseEvent | TouchEvent): Point => {
		const rect = hwCanvas.getBoundingClientRect();
		let clientX, clientY;

		if (window.TouchEvent && e instanceof TouchEvent) {
			clientX = e.touches[0].clientX;
			clientY = e.touches[0].clientY;
		} else {
			clientX = (e as MouseEvent).clientX;
			clientY = (e as MouseEvent).clientY;
		}

		return {
			x: clientX - rect.left,
			y: clientY - rect.top
		};
	};

	const clearHandwriting = () => {
		const { handwriting, ...rest } = note;
		dispatch('update', rest as StickyNoteAnnotation);
		if (hwCtx) {
			hwCtx.clearRect(0, 0, hwCanvas.width, hwCanvas.height);
		}
	};

	onMount(() => {
		if (isEditing && textareaRef) {
			textareaRef.focus();
			autoResizeTextarea();
		}
		if (note.handwriting && note.handwriting.length > 0) {
			// Delay slightly to ensure DOM gives valid dimensions
			setTimeout(initHwCanvas, 100);
		}
	});

	// Auto-resize when text changes
	$: if (textareaRef && note.text) {
		setTimeout(autoResizeTextarea, 0);
	}

	// Redraw handwriting when note resizes
	$: if (!isResizing && hwCanvas) {
		setTimeout(redrawHandwriting, 50);
	}
</script>

<!-- svelte-ignore a11y-no-noninteractive-tabindex -->
<!-- svelte-ignore a11y-no-noninteractive-element-interactions -->
<div
	bind:this={noteElement}
	class="sticky-note"
	style:left="{displayX}px"
	style:top="{displayY}px"
	style:width="{displayWidth}px"
	style:height="{displayHeight}px"
	style:background-color={note.backgroundColor}
	style:font-size="{note.fontSize * scale}px"
	class:editing={isEditing || isHandwritingMode}
	class:dragging={isDragging}
	class:resizing={isResizing}
	class:collapsed={isCollapsed}
	on:mousedown={isHandwritingMode ? null : handleMouseDown}
	on:dblclick={handleDoubleClick}
	on:contextmenu={handleContextMenu}
	role="button"
	tabindex="0"
	aria-label="Sticky note: {note.text || 'Empty note'}"
>
	<!-- Header / Toolbar zone -->
	<div
		class="note-toolbar"
		on:mousedown|stopPropagation={isHandwritingMode ? null : handleMouseDown}
	>
		<button
			class="collapse-btn"
			on:click|stopPropagation={toggleCollapse}
			title={isCollapsed ? 'Expand' : 'Collapse'}
		>
			{#if isCollapsed}
				<ChevronDown size={14} />
			{:else}
				<ChevronUp size={14} />
			{/if}
		</button>

		{#if !isCollapsed && !viewOnlyMode}
			<div class="toolbar-actions">
				<button
					class="action-btn"
					class:active={isRecording}
					on:click|stopPropagation={toggleRecording}
					title={isRecording ? 'Stop Recording' : 'Record Audio'}
				>
					{#if isRecording}
						<Square size={14} class="text-red-500 animate-pulse" />
					{:else}
						<Mic size={14} />
					{/if}
				</button>
				<button
					class="action-btn"
					class:active={isAddingLink}
					on:click|stopPropagation={() => (isAddingLink = !isAddingLink)}
					title="Attach Link"
				>
					<Link2 size={14} />
				</button>
				<button
					class="action-btn"
					class:active={isHandwritingMode}
					on:click|stopPropagation={toggleHandwriting}
					title="Draw Handwriting"
				>
					<PenTool size={14} />
				</button>
			</div>
		{/if}
		<!-- Delete button -->
		{#if !viewOnlyMode}
			<button
				class="delete-btn"
				on:click|stopPropagation={handleDelete}
				title="Delete sticky note"
				aria-label="Delete sticky note"
			>
				×
			</button>
		{/if}
	</div>

	{#if !isCollapsed}
		<!-- Link Input Area -->
		{#if isAddingLink && !viewOnlyMode}
			<div class="link-input-area" on:mousedown|stopPropagation>
				<input
					type="url"
					bind:value={linkInput}
					placeholder="https://example.com"
					class="link-input"
					on:keydown={(e) => e.key === 'Enter' && saveLink()}
				/>
				<button on:click={saveLink} class="link-save-btn">Add</button>
			</div>
		{/if}

		<!-- Attached Link Preview -->
		{#if note.linkUrl}
			<div
				class="link-preview"
				on:mouseenter={() => (showLinkPreview = true)}
				on:mouseleave={() => (showLinkPreview = false)}
				on:mousedown|stopPropagation
			>
				<a href={note.linkUrl} target="_blank" rel="noopener noreferrer" class="link-anchor">
					<ExternalLink size={12} class="mr-1 inline" />
					{note.linkUrl}
				</a>
				{#if !viewOnlyMode}
					<button class="delete-attachment-btn" on:click|stopPropagation={removeLink}
						><Trash2 size={12} /></button
					>
				{/if}
				{#if showLinkPreview}
					<div class="hover-preview-tooltip">
						<span class="font-semibold text-xs text-brand-blue mb-1 block">Link Preview</span>
						<p class="text-xs text-gray-500 truncate">{note.linkUrl}</p>
					</div>
				{/if}
			</div>
		{/if}

		<!-- Attached Audio Player -->
		{#if note.audioUrl}
			<div class="audio-container" on:mousedown|stopPropagation>
				<!-- svelte-ignore a11y-media-has-caption -->
				<audio src={note.audioUrl} controls class="audio-player"></audio>
				{#if !viewOnlyMode}
					<button
						class="delete-attachment-btn"
						on:click|stopPropagation={deleteAudio}
						title="Delete Audio"><Trash2 size={12} /></button
					>
				{/if}
			</div>
		{/if}

		<!-- Content area -->
		<div class="content-wrapper" class:split-mode={note.handwriting || isHandwritingMode}>
			<!-- Text Content -->
			<div class="text-zone">
				{#if isEditing}
					<textarea
						bind:this={textareaRef}
						class="note-textarea"
						value={note.text}
						on:input={handleTextChange}
						on:blur={handleBlur}
						on:keydown={handleKeydown}
						on:mousedown|stopPropagation
						placeholder="Type your note..."
						style:font-size="{note.fontSize * scale}px"
					></textarea>
				{:else}
					<div
						class="note-content"
						style:font-size="{note.fontSize * scale}px"
						on:mousedown|stopPropagation={isHandwritingMode ? null : handleDoubleClick}
					>
						{#if note.text.trim()}
							{note.text}
						{:else}
							<span class="placeholder">Double-click to edit text</span>
						{/if}
					</div>
				{/if}
			</div>

			<!-- Handwriting Canvas Zone -->
			{#if note.handwriting || isHandwritingMode}
				<div class="handwriting-zone" class:active-drawing={isHandwritingMode}>
					{#if !viewOnlyMode && isHandwritingMode}
						<div class="hw-controls" on:mousedown|stopPropagation>
							<span class="text-[10px] font-bold text-blue-600">DRAWING MODE</span>
							<button
								class="text-red-500 hover:bg-red-50 p-1 rounded"
								on:click={clearHandwriting}
								title="Clear Drawing"><Trash2 size={12} /></button
							>
						</div>
					{/if}
					<!-- svelte-ignore a11y-no-noninteractive-element-interactions -->
					<canvas
						bind:this={hwCanvas}
						class="hw-canvas"
						on:mousedown={hwDown}
						on:mousemove={hwMove}
						on:mouseup={hwUp}
						on:mouseleave={hwUp}
						on:touchstart={hwDown}
						on:touchmove={hwMove}
						on:touchend={hwUp}
					></canvas>
				</div>
			{/if}
		</div>

		<!-- Resize handle -->
		{#if !viewOnlyMode && !isCollapsed}
			<!-- svelte-ignore a11y-no-static-element-interactions -->
			<div
				class="resize-handle"
				on:mousedown|stopPropagation={handleResizeMouseDown}
				title="Drag to resize"
				role="button"
				tabindex="0"
				aria-label="Resize sticky note"
			></div>
		{/if}
	{/if}
</div>

<style>
	.sticky-note {
		position: absolute;
		border: 1px solid rgba(0, 0, 0, 0.2);
		border-radius: 8px;
		box-shadow:
			0 2px 4px rgba(0, 0, 0, 0.1),
			0 4px 8px rgba(0, 0, 0, 0.05);
		cursor: move;
		user-select: none;
		overflow: hidden;
		transition: all 0.1s ease;
		padding: 8px 8px 4px 8px;
		box-sizing: border-box;
		font-family: 'ReenieBeanie', cursive;
		line-height: 1.4;
		z-index: 100;
		background: linear-gradient(135deg, var(--bg-color) 0%, var(--bg-color) 100%);
	}

	.sticky-note:hover {
		box-shadow:
			0 4px 8px rgba(0, 0, 0, 0.15),
			0 8px 16px rgba(0, 0, 0, 0.1);
		transform: translateY(-1px);
	}

	.sticky-note.editing {
		cursor: default;
		border-color: #3b82f6;
		box-shadow:
			0 0 0 2px rgba(59, 130, 246, 0.2),
			0 4px 8px rgba(0, 0, 0, 0.15);
	}

	.sticky-note.dragging {
		cursor: grabbing;
		transform: rotate(2deg) scale(1.02);
		z-index: 101;
	}

	.sticky-note.resizing {
		cursor: nw-resize;
	}

	.sticky-note.collapsed {
		height: auto !important;
		min-height: auto !important;
		resize: none;
	}

	.delete-btn {
		position: absolute;
		top: 4px;
		right: 4px;
		width: 20px;
		height: 20px;
		border: none;
		background: rgba(239, 68, 68, 0.8);
		color: white;
		border-radius: 50%;
		cursor: pointer;
		font-size: 12px;
		font-weight: bold;
		line-height: 1;
		opacity: 0;
		transition: opacity 0.2s ease;
		z-index: 1;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.sticky-note:hover .delete-btn {
		opacity: 1;
	}

	.delete-btn:hover {
		background: rgba(239, 68, 68, 1);
		transform: scale(1.1);
	}

	.note-toolbar {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 2px 4px;
		margin-bottom: 4px;
		border-bottom: 1px solid rgba(0, 0, 0, 0.05);
		min-height: 24px;
		background: rgba(255, 255, 255, 0.4);
		border-radius: 4px;
	}

	.collapse-btn {
		background: none;
		border: none;
		cursor: pointer;
		padding: 4px;
		display: flex;
		align-items: center;
		justify-content: center;
		color: #4b5563;
		border-radius: 4px;
	}
	.collapse-btn:hover {
		background: rgba(0, 0, 0, 0.05);
	}

	.toolbar-actions {
		display: flex;
		gap: 2px;
	}

	.action-btn {
		background: none;
		border: none;
		cursor: pointer;
		padding: 4px;
		display: flex;
		align-items: center;
		justify-content: center;
		color: #4b5563;
		border-radius: 4px;
		transition: background 0.1s;
	}
	.action-btn:hover {
		background: rgba(0, 0, 0, 0.05);
	}
	.action-btn.active {
		background: rgba(37, 99, 235, 0.1);
		color: #2563eb;
	}

	.link-input-area {
		display: flex;
		gap: 4px;
		margin-bottom: 8px;
		padding: 4px;
		background: rgba(255, 255, 255, 0.5);
		border-radius: 4px;
	}
	.link-input {
		flex: 1;
		font-size: 11px;
		padding: 4px 6px;
		border: 1px solid rgba(0, 0, 0, 0.1);
		border-radius: 4px;
		outline: none;
		background: white;
	}
	.link-save-btn {
		font-size: 10px;
		padding: 2px 6px;
		background: #2563eb;
		color: white;
		border: none;
		border-radius: 4px;
		cursor: pointer;
	}

	.link-preview {
		position: relative;
		margin-bottom: 8px;
		padding: 4px 8px;
		background: rgba(37, 99, 235, 0.05);
		border-left: 3px solid #2563eb;
		border-radius: 0 4px 4px 0;
		display: flex;
		justify-content: space-between;
		align-items: center;
	}
	.link-anchor {
		font-size: 11px;
		color: #2563eb;
		text-decoration: none;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		max-width: 80%;
	}
	.link-anchor:hover {
		text-decoration: underline;
	}

	.hover-preview-tooltip {
		position: absolute;
		top: 100%;
		left: 0;
		width: 200px;
		background: white;
		border: 1px solid #e5e7eb;
		box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.1);
		padding: 8px;
		border-radius: 6px;
		z-index: 200;
		font-family: system-ui, sans-serif;
	}

	.audio-container {
		display: flex;
		align-items: center;
		gap: 4px;
		margin-bottom: 8px;
		background: rgba(255, 255, 255, 0.5);
		padding: 4px;
		border-radius: 6px;
	}
	.audio-player {
		height: 24px;
		width: 100%;
		border-radius: 4px;
	}

	.delete-attachment-btn {
		background: none;
		border: none;
		color: #ef4444;
		cursor: pointer;
		padding: 4px;
		opacity: 0.6;
	}
	.delete-attachment-btn:hover {
		opacity: 1;
		background: rgba(239, 68, 68, 0.1);
		border-radius: 4px;
	}

	.content-wrapper {
		display: flex;
		flex-direction: column;
		height: calc(100% - 32px); /* minus toolbar height */
		gap: 8px;
	}
	.content-wrapper.split-mode .text-zone {
		flex: 1;
		min-height: 40px;
	}
	.content-wrapper.split-mode .handwriting-zone {
		flex: 1;
		min-height: 50px;
		border-top: 1px dashed rgba(0, 0, 0, 0.1);
		padding-top: 4px;
	}

	.text-zone {
		height: 100%;
		flex: 1;
	}

	.handwriting-zone {
		position: relative;
		width: 100%;
		height: 100%;
		background: rgba(255, 255, 255, 0.3);
		border-radius: 4px;
		display: flex;
		flex-direction: column;
	}
	.handwriting-zone.active-drawing {
		background: rgba(255, 255, 255, 0.7);
		box-shadow: inset 0 0 0 2px rgba(37, 99, 235, 0.3);
		cursor: crosshair;
	}
	.hw-controls {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 2px 4px;
		background: rgba(255, 255, 255, 0.8);
		border-bottom: 1px solid rgba(0, 0, 0, 0.05);
	}
	.hw-canvas {
		flex: 1;
		width: 100%;
		height: 100%;
		touch-action: none;
	}

	.note-textarea {
		width: 100%;
		height: 100%;
		border: none;
		background: transparent;
		font-family: inherit;
		font-size: inherit;
		line-height: inherit;
		resize: none;
		outline: none;
		padding: 0;
		margin: 0;
		color: #2d3748;
		overflow-y: auto;
		min-height: 60px;
	}

	.note-textarea::placeholder {
		color: #9ca3af;
		font-style: italic;
	}

	.note-content {
		width: 100%;
		height: 100%;
		color: #2d3748;
		white-space: pre-wrap;
		word-wrap: break-word;
		overflow-y: auto;
		padding-right: 4px;
		padding-bottom: 0;
	}

	.placeholder {
		color: #9ca3af;
		font-style: italic;
		font-size: 0.9em;
	}

	.resize-handle {
		position: absolute;
		bottom: 0;
		right: 0;
		width: 16px;
		height: 16px;
		cursor: nw-resize;
		background: linear-gradient(
			-45deg,
			transparent 0%,
			transparent 40%,
			#9ca3af 40%,
			#9ca3af 60%,
			transparent 60%
		);
		opacity: 0.5;
	}

	.sticky-note:hover .resize-handle {
		opacity: 1;
	}

	/* Add some visual texture to mimic real sticky notes */
	.sticky-note::before {
		content: '';
		position: absolute;
		top: 0;
		left: 0;
		right: 0;
		bottom: 0;
		background:
			radial-gradient(circle at 20% 80%, rgba(255, 255, 255, 0.3) 0%, transparent 15%),
			radial-gradient(circle at 80% 20%, rgba(255, 255, 255, 0.2) 0%, transparent 15%),
			radial-gradient(circle at 40% 40%, rgba(255, 255, 255, 0.1) 0%, transparent 15%);
		pointer-events: none;
		border-radius: inherit;
	}

	/* Scrollbar styling for webkit browsers */
	.note-textarea::-webkit-scrollbar,
	.note-content::-webkit-scrollbar {
		width: 4px;
	}

	.note-textarea::-webkit-scrollbar-track,
	.note-content::-webkit-scrollbar-track {
		background: transparent;
	}

	.note-textarea::-webkit-scrollbar-thumb,
	.note-content::-webkit-scrollbar-thumb {
		background: rgba(0, 0, 0, 0.2);
		border-radius: 2px;
	}

	.note-textarea::-webkit-scrollbar-thumb:hover,
	.note-content::-webkit-scrollbar-thumb:hover {
		background: rgba(0, 0, 0, 0.3);
	}
</style>
