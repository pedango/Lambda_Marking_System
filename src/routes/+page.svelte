<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/stores';
	import { goto } from '$app/navigation';
	import { browser } from '$app/environment';
	import { listen } from '@tauri-apps/api/event';
	import { readFile as readFilePlugin } from '@tauri-apps/plugin-fs';
	import { invoke } from '@tauri-apps/api/core';
	import PDFViewer from '$lib/components/PDFViewer.svelte';
	import Toolbar from '$lib/components/Toolbar.svelte';
	import KeyboardShortcuts from '$lib/components/KeyboardShortcuts.svelte';
	import TemplatePicker from '$lib/components/TemplatePicker.svelte';
	import DebugPanel from '$lib/components/DebugPanel.svelte';
	import PageThumbnails from '$lib/components/PageThumbnails.svelte';
	import Footer from '$lib/components/Footer.svelte';
	import GlobalStyles from '$lib/components/GlobalStyles.svelte';
	import DragOverlay from '$lib/components/DragOverlay.svelte';

	import DropboxChooser from '$lib/components/DropboxChooser.svelte';
	import { pdfState, redo, setCurrentPDF, setTool, undo } from '$lib/stores/drawingStore';
	import { toastStore } from '$lib/stores/toastStore';
	import { MAX_FILE_SIZE } from '$lib/constants';
	import { handleSearchLinkClick } from '$lib/utils/navigationUtils';
	import { storeUploadedFile } from '$lib/utils/fileStorageUtils';
	import { isTauri } from '$lib/utils/tauriUtils';
	import { getFormattedVersion } from '$lib/utils/version';
	import { PDFExporter } from '$lib/utils/pdfExport';
	import { exportCurrentPDFAsLPDF, importLPDFFile } from '$lib/utils/lpdfExport';
	import { exportCurrentPDFAsDocx } from '$lib/utils/docxExport';
	import {
		createBlankPDF,
		isValidLPDFFile,
		isValidMarkdownFile,
		isValidPDFFile
	} from '$lib/utils/pdfUtils';
	import { convertMarkdownToPDF, readMarkdownFile } from '$lib/utils/markdownUtils';
	import { trackFullscreenToggle, trackPdfExport } from '$lib/utils/analytics';
	import { keyboardShortcuts } from '$lib/utils/keyboardShortcuts';
	import { handleFileUploadClick, handleStampToolClick } from '$lib/utils/pageKeyboardHelpers';

	let pdfViewer: PDFViewer;
	let currentFile: File | string | null = null;
	let dragOver = false;
	let showWelcome = true;
	let showShortcuts = false;
	let isFullscreen = false;
	let showThumbnails = true; // always on when PDF loaded
	let showUrlInput = false;
	let urlInput = '';
	let urlError = '';
	let focusMode = false;
	let presentationMode = false;
	let showTemplatePicker = false;

	let showDebugPanel = false;
	let dropboxChooser: DropboxChooser;
	let isDropboxLoading = false;
	let fileInput: HTMLInputElement;

	// File loading variables
	// (hasLoadedFromCommandLine removed - was unused dead code)

	// Debug state changes (development only)
	$: if (import.meta.env.DEV) {
		console.log('State changed:', {
			currentFile: !!currentFile,
			showWelcome,
			dragOver,
			fileType: currentFile ? (typeof currentFile === 'string' ? 'string' : 'File') : 'null'
		});
	}

	// Redirect from /?pdf=URL to /pdf/URL for better URL structure
	$: if (browser && $page && $page.url) {
		const pdfUrl = $page.url.searchParams.get('pdf');
		if (pdfUrl) {
			console.log('[PDF URL] Redirecting to new URL structure:', pdfUrl);
			const encodedUrl = encodeURIComponent(pdfUrl);
			goto(`/pdf/${encodedUrl}`);
		}
	}

	async function handleFileUpload(files: FileList) {
		console.log('handleFileUpload called with:', files);

		// Early guard: Check if FileList is empty or no file selected
		if (files.length === 0) {
			console.log('No files in FileList');
			toastStore.error('No File Selected', 'No file selected — please choose a PDF to upload.');
			return;
		}

		const file = files[0];
		console.log('Selected file:', file?.name, 'Type:', file?.type, 'Size:', file?.size);

		// Additional guard: Check if file is undefined/null
		if (!file) {
			console.log('File is undefined or null');
			toastStore.error('No File Selected', 'No file selected — please choose a PDF to upload.');
			return;
		}

		// Check if it's a PDF, Markdown, or LPDF file
		const isPDF = isValidPDFFile(file);
		const isMarkdown = isValidMarkdownFile(file);
		const isLPDF = isValidLPDFFile(file);

		if (!isPDF && !isMarkdown && !isLPDF) {
			console.log('Invalid file type');
			toastStore.error('Invalid File', 'Please choose a valid PDF, Markdown, or LPDF file.');
			return;
		}

		// Check file size before attempting to store
		if (file.size > MAX_FILE_SIZE) {
			console.log('File too large');
			toastStore.error(
				'File Too Large',
				`File size (${(file.size / (1024 * 1024)).toFixed(1)}MB) exceeds the maximum limit of ${MAX_FILE_SIZE / (1024 * 1024)}MB.`
			);
			return;
		}

		// If it's an LPDF file, import it and treat the extracted PDF like a normal PDF upload
		if (isLPDF) {
			console.log('LPDF file detected, importing...');
			try {
				const result = await importLPDFFile(file);
				if (result.success && result.pdfFile) {
					console.log('🎉 LPDF imported successfully, loading PDF...');

					// Validate extracted PDF size to prevent bypass of upload size limits
					if (result.pdfFile.size > MAX_FILE_SIZE) {
						console.log('Extracted PDF too large:', result.pdfFile.size);
						toastStore.error(
							'Extracted PDF Too Large',
							`The PDF inside the LPDF file (${(result.pdfFile.size / (1024 * 1024)).toFixed(1)}MB) exceeds the maximum limit of ${MAX_FILE_SIZE / (1024 * 1024)}MB.`
						);
						return;
					}

					// Store the extracted PDF file and navigate like a normal PDF upload
					const storeResult = await storeUploadedFile(result.pdfFile);

					if (storeResult.success && storeResult.id) {
						console.log(
							'Extracted PDF stored successfully, navigating to pdf-upload with ID:',
							storeResult.id
						);
						goto(`/pdf-upload?fileId=${storeResult.id}`);
					} else {
						console.error('Failed to store extracted PDF:', storeResult.error);
						toastStore.error('Storage Error', 'Failed to load the PDF from LPDF file.');
					}
				} else {
					console.log('❌ LPDF import failed or was cancelled');
				}
			} catch (error) {
				console.error('LPDF import failed:', error);
				toastStore.error('Import Failed', 'LPDF import failed. Please try again.');
			}
			return;
		}

		console.log('Processing file and navigating to pdf-upload page');

		try {
			let fileToStore = file;

			// If it's a markdown file, convert it to PDF first
			if (isMarkdown) {
				console.log('Converting markdown file to PDF...');
				toastStore.info('Converting...', 'Converting markdown to PDF, please wait...');

				try {
					const markdownContent = await readMarkdownFile(file);
					const pdfFilename = file.name.replace(/\.(md|markdown|mdown|mkd|mkdn)$/i, '.pdf');
					fileToStore = await convertMarkdownToPDF(markdownContent, pdfFilename);
					console.log('Markdown converted to PDF successfully');
				} catch (conversionError) {
					console.error('Failed to convert markdown to PDF:', conversionError);
					toastStore.error(
						'Conversion Failed',
						'Failed to convert markdown to PDF. Please check your file.'
					);
					return;
				}
			}

			// Store the file (original PDF or converted from markdown) in IndexedDB/sessionStorage
			const result = await storeUploadedFile(fileToStore);

			if (result.success && result.id) {
				// Navigate to pdf-upload page with the file ID
				console.log('File stored successfully, navigating to pdf-upload with ID:', result.id);
				goto(`/pdf-upload?fileId=${result.id}`);
			} else {
				console.error('Failed to store file:', result.error);
				// Error toast is already shown by the storage utility
			}
		} catch (error) {
			console.error('Error during file upload process:', error);
			toastStore.error('Upload Error', 'Failed to process the PDF file. Please try again.');
		}
	}

	function isValidPdfUrl(url: string): boolean {
		try {
			const validUrl = new URL(url);
			return validUrl.protocol === 'https:' || validUrl.protocol === 'http:';
		} catch {
			return false;
		}
	}

	// Replace your handleFileFromCommandLine function with this enhanced debug version

	async function handleFileFromCommandLine(filePath: string): Promise<boolean> {
		if (import.meta.env.DEV) {
			console.log('*** HANDLING FILE FROM COMMAND LINE ***');
			console.log('File path:', filePath);
		}

		// File loading from command line initiated

		try {
			// Step 1: Validate path
			if (!filePath || typeof filePath !== 'string') {
				throw new Error('Invalid file path received');
			}

			// Step 2: Sanitize path
			let cleanPath = filePath.trim();
			if (cleanPath.startsWith('"') && cleanPath.endsWith('"')) {
				cleanPath = cleanPath.slice(1, -1);
			}

			// Step 3: Extract filename
			const fileName = cleanPath.split(/[\\/]/).pop() || 'document.pdf';

			// Step 4: Check if it's a supported file type
			const lowerFileName = fileName.toLowerCase();
			const isPDF = lowerFileName.endsWith('.pdf');
			const isMarkdown = lowerFileName.endsWith('.md');
			const isLPDF = lowerFileName.endsWith('.lpdf');

			if (!isPDF && !isMarkdown && !isLPDF) {
				console.log('Unsupported file type:', fileName);
				return false;
			}

			// Step 5: Try to read the file
			let fileData: Uint8Array;
			try {
				// Try using the Rust command first to avoid glob pattern issues
				const fileContent = await invoke('read_file_content', { filePath: cleanPath });

				// Validate the result before casting
				if (!Array.isArray(fileContent) || !fileContent.every((x) => typeof x === 'number')) {
					throw new Error(
						`Invalid response from read_file_content: expected array of numbers, got ${typeof fileContent}`
					);
				}

				fileData = new Uint8Array(fileContent);
			} catch (readError: unknown) {
				const errorMsg = readError instanceof Error ? readError.message : String(readError);
				console.error('File read error:', errorMsg);

				// Try alternative path formats
				const altPaths = [
					cleanPath.replace(/\\/g, '/'),
					cleanPath.replace(/\//g, '\\'),
					`"${cleanPath}"` // Try with quotes
				];

				let success = false;
				for (const altPath of altPaths) {
					try {
						fileData = await readFilePlugin(altPath);
						cleanPath = altPath;
						success = true;
						break;
					} catch (altError: unknown) {
						console.warn('Alternative path failed:', altPath, altError);
					}
				}

				if (!success) {
					console.error('All path formats failed');
					return false;
				}
			}

			// Step 6: Validate file content (only for actual PDFs, skip for markdown and LPDF)
			if (isPDF) {
				// Only validate PDF header for actual PDF files, not LPDF packages
				const pdfHeader = new Uint8Array(fileData!.slice(0, 4));
				const pdfSignature = String.fromCharCode(...pdfHeader);
				if (pdfSignature !== '%PDF') {
					console.error('Invalid PDF signature:', pdfSignature);
					return false;
				}
			}
			// LPDF files are ZIP packages, they'll be imported/extracted in the upload route
			// Markdown files are plain text, they'll be converted in the upload route

			// Step 7: Create File object with appropriate MIME type
			const mimeType = isMarkdown ? 'text/markdown' : 'application/pdf';
			const file = new File([new Uint8Array(fileData!)], fileName, { type: mimeType });

			// Step 8: Size check
			if (file.size > MAX_FILE_SIZE) {
				console.error('File too large:', file.size);
				return false;
			}

			// Step 9: Handle based on file type
			if (isMarkdown || isLPDF) {
				// For markdown and LPDF, navigate to upload route (same as drag-drop)
				console.log('Storing file and navigating to pdf-upload route');
				const result = await storeUploadedFile(file);

				if (result.success && result.id) {
					goto(`/pdf-upload?fileId=${result.id}`);

					// Mark as processed
					try {
						await invoke('mark_file_processed');
					} catch (e) {
						console.warn('Could not mark as processed (not critical)');
					}

					console.log('File loaded successfully from command line');
					return true;
				} else {
					console.error('Failed to store file:', result.error);
					return false;
				}
			} else {
				// For PDF, load directly in current view
				currentFile = file;
				showWelcome = false;

				// Set PDF for auto-save
				setCurrentPDF(file.name, file.size);

				// Mark as processed
				try {
					await invoke('mark_file_processed');
				} catch (e) {
					console.warn('Could not mark as processed (not critical)');
				}

				console.log('PDF loaded successfully from command line');
				return true;
			}
		} catch (error: unknown) {
			const errorMsg = error instanceof Error ? error.message : String(error);
			console.error('Unexpected error in handleFileFromCommandLine:', errorMsg);
			return false;
		}
	}

	// Multiple strategies for checking files
	async function checkForPendingFiles() {
		try {
			if (import.meta.env.DEV) {
				console.log('Checking for pending files (strategy 1: command)...');
			}
			const pendingFile = await invoke('get_pending_file');

			// Validate the result before casting
			if (pendingFile !== null && typeof pendingFile !== 'string') {
				if (import.meta.env.DEV) {
					console.error('Invalid response from get_pending_file: expected string or null');
				}
				return;
			}

			if (pendingFile) {
				if (import.meta.env.DEV) {
					console.log('Found pending file via command:', pendingFile);
				}
				const success = await handleFileFromCommandLine(pendingFile);

				if (success) {
					// Check for more files
					setTimeout(checkForPendingFiles, 100);
				}
			} else if (import.meta.env.DEV) {
				console.log('No pending files found via command');
			}
		} catch (error) {
			if (import.meta.env.DEV) {
				console.error('Error checking for pending files:', error);
			}
		}
	}

	async function checkFileAssociations() {
		try {
			if (import.meta.env.DEV) {
				console.log('Checking file associations (strategy 2: direct check)...');
			}
			const pdfFiles = await invoke('check_file_associations');

			// Validate the result before casting
			if (!Array.isArray(pdfFiles) || !pdfFiles.every((x) => typeof x === 'string')) {
				if (import.meta.env.DEV) {
					console.error('Invalid response from check_file_associations: expected array of strings');
				}
				return;
			}

			if (pdfFiles.length > 0) {
				if (import.meta.env.DEV) {
					console.log('Found PDF files via direct check:', pdfFiles);
				}
				for (const pdfFile of pdfFiles) {
					const success = await handleFileFromCommandLine(pdfFile);
					if (success) {
						break; // Only load the first one
					}
				}
			} else if (import.meta.env.DEV) {
				console.log('No PDF files found via direct check');
			}
		} catch (error) {
			if (import.meta.env.DEV) {
				console.error('Error checking file associations:', error);
			}
		}
	}

	function fixDropboxUrl(url: string): string {
		try {
			const urlObj = new URL(url);

			if (!urlObj.hostname.includes('dropbox.com')) {
				return url;
			}

			// Remove problematic st parameter and ensure dl=1
			urlObj.searchParams.delete('st');
			urlObj.searchParams.set('dl', '1');

			// For /scl/fi/ format, try to convert to dropboxusercontent.com
			if (urlObj.pathname.includes('/scl/fi/')) {
				const pathMatch = urlObj.pathname.match(/\/scl\/fi\/([^\/]+)\/(.+)/);
				if (pathMatch) {
					const fileId = pathMatch[1];
					const fileName = pathMatch[2];
					const rlkey = urlObj.searchParams.get('rlkey');

					if (rlkey) {
						console.log('Converting to dropboxusercontent.com domain');
						return `https://dl.dropboxusercontent.com/scl/fi/${fileId}/${fileName}?rlkey=${rlkey}&dl=1`;
					}
				}
			}

			return urlObj.toString();
		} catch (error) {
			console.warn('Error fixing Dropbox URL:', error);
			return url;
		}
	}

	async function handlePdfUrlLoad(url: string) {
		console.log('[handlePdfUrlLoad] Starting with URL:', url);

		if (!isValidPdfUrl(url)) {
			console.log('Invalid PDF URL');
			toastStore.error('Invalid URL', 'Invalid PDF URL. Please provide a valid web address.');
			return;
		}

		// Fix Dropbox URLs
		const fixedUrl = fixDropboxUrl(url);
		console.log('Fixed URL:', fixedUrl);

		console.log('Setting currentFile and hiding welcome');
		currentFile = fixedUrl;
		showWelcome = false;

		// Set current PDF for auto-save functionality
		const filename = extractFilenameFromUrl(fixedUrl);
		setCurrentPDF(filename, 0);
		console.log('PDF URL setup completed');
	}

	function extractFilenameFromUrl(url: string): string {
		try {
			const urlObj = new URL(url);

			// For Dropbox URLs, extract from path
			if (urlObj.hostname.includes('dropbox.com')) {
				const pathMatch = urlObj.pathname.match(/\/scl\/fi\/[^\/]+\/(.+)/);
				if (pathMatch) {
					return pathMatch[1];
				}
			}

			const pathname = urlObj.pathname;
			const filename = pathname.split('/').pop() || 'document.pdf';

			// Ensure .pdf extension
			return filename.toLowerCase().endsWith('.pdf') ? filename : filename + '.pdf';
		} catch {
			return 'document.pdf';
		}
	}

	function handleDrop(event: DragEvent) {
		console.log('=== DROP EVENT TRIGGERED ===');
		event.preventDefault();
		event.stopPropagation();

		// Reset drag state immediately
		dragOver = false;

		if (event.dataTransfer?.files && event.dataTransfer.files.length > 0) {
			console.log('Files detected in drop:', event.dataTransfer.files.length);
			console.log('File details:', {
				name: event.dataTransfer.files[0]?.name,
				type: event.dataTransfer.files[0]?.type,
				size: event.dataTransfer.files[0]?.size
			});

			// Process the files
			handleFileUpload(event.dataTransfer.files);
		} else {
			console.log('No files in drop event');
			console.log('DataTransfer types:', event.dataTransfer?.types);
			console.log('DataTransfer files:', event.dataTransfer?.files);
		}
	}

	function handleDragOver(event: DragEvent) {
		event.preventDefault();
		event.stopPropagation();

		// Only set dragOver to true if we have files
		if (event.dataTransfer?.types.includes('Files')) {
			if (!dragOver) {
				console.log('Drag over with files - setting dragOver to true');
				dragOver = true;
			}
		}
	}

	function handleDragEnter(event: DragEvent) {
		event.preventDefault();
		event.stopPropagation();

		// Only set dragOver to true if we have files
		if (event.dataTransfer?.types.includes('Files')) {
			console.log('Drag enter with files - setting dragOver to true');
			dragOver = true;
		}
	}

	function handleDragLeave(event: DragEvent) {
		event.preventDefault();
		event.stopPropagation();

		// Check if we're actually leaving the main container
		const mainElement = event.currentTarget as Element;
		const relatedTarget = event.relatedTarget as Element;

		// If relatedTarget is null (leaving the window) or not a child of main, we're truly leaving
		if (!relatedTarget || !mainElement.contains(relatedTarget)) {
			console.log('Drag leave - setting dragOver to false');
			dragOver = false;
		}
	}

	// Page-specific keyboard shortcuts (F11, Escape)
	function handlePageSpecificKeys(event: KeyboardEvent) {
		switch (event.key) {
			case 'F11':
				event.preventDefault();
				toggleFullscreen();
				break;
			case 'Escape':
				if (isFullscreen) {
					exitFullscreen();
				} else if (showShortcuts) {
					showShortcuts = false;
				}
				break;
		}
	}

	function handleWheel(event: WheelEvent) {
		if (event.ctrlKey) {
			event.preventDefault();
			const zoomIn = event.deltaY < 0;
			if (zoomIn) {
				pdfViewer?.zoomIn();
			} else {
				pdfViewer?.zoomOut();
			}
		}
	}

	function toggleFullscreen() {
		if (!document.fullscreenElement) {
			enterFullscreen();
		} else {
			exitFullscreen();
		}
	}

	function enterFullscreen() {
		if (document.documentElement.requestFullscreen) {
			document.documentElement.requestFullscreen();
			isFullscreen = true;

			// Track fullscreen toggle
			trackFullscreenToggle(true, 'keyboard_shortcut');
		}
	}

	function exitFullscreen() {
		if (document.fullscreenElement && document.exitFullscreen) {
			document.exitFullscreen();
			isFullscreen = false;

			// Track fullscreen toggle
			trackFullscreenToggle(false, 'keyboard_shortcut');
		}
	}

	async function handleExportPDF() {
		if (!currentFile || !pdfViewer) {
			toastStore.warning('No PDF', 'No PDF to export');
			return;
		}

		try {
			let pdfBytes: Uint8Array;
			let originalName: string;

			if (typeof currentFile === 'string') {
				console.log('Fetching PDF data from URL for export:', currentFile);
				const response = await fetch(currentFile);
				if (!response.ok) {
					throw new Error(`Failed to fetch PDF: ${response.statusText}`);
				}
				const arrayBuffer = await response.arrayBuffer();
				pdfBytes = new Uint8Array(arrayBuffer);
				originalName = extractFilenameFromUrl(currentFile).replace(/\.pdf$/i, '');
			} else {
				const arrayBuffer = await currentFile.arrayBuffer();
				pdfBytes = new Uint8Array(arrayBuffer);
				originalName = currentFile.name.replace(/\.pdf$/i, '');
			}

			const exporter = new PDFExporter();
			exporter.setOriginalPDF(pdfBytes);

			// Export all pages with annotations
			console.log('Exporting PDF with', $pdfState.totalPages, 'pages');

			for (let pageNum = 1; pageNum <= $pdfState.totalPages; pageNum++) {
				console.log(`Processing page ${pageNum} for export...`);

				// Check if this page has any annotations
				const hasAnnotations = await pdfViewer.pageHasAnnotations(pageNum);

				// Always try to create merged canvas for all pages to debug the issue
				console.log(
					`Page ${pageNum} has annotations: ${hasAnnotations}. Creating merged canvas anyway...`
				);
				const mergedCanvas = await pdfViewer.getMergedCanvasForPage(pageNum);
				if (mergedCanvas) {
					exporter.setPageCanvas(pageNum, mergedCanvas);
					console.log(`Added merged canvas for page ${pageNum}`);
				} else {
					console.log(`Failed to create merged canvas for page ${pageNum}`);
				}
			}

			const annotatedPdfBytes = await exporter.exportToPDF();
			const filename = `${originalName}_annotated.pdf`;

			const success = await PDFExporter.exportFile(annotatedPdfBytes, filename, 'application/pdf');
			if (success) {
				console.log('PDF exported successfully:', filename);

				// Track successful PDF export
				trackPdfExport('pdf', $pdfState.totalPages, annotatedPdfBytes.length);
			} else {
				console.log('Export was cancelled by user');
			}
		} catch (error) {
			console.error('Export failed:', error);
			toastStore.error('Export Failed', 'Export failed. Please try again.');
		}
	}

	async function handleExportLPDF() {
		if (!currentFile || !pdfViewer) {
			toastStore.warning('No PDF', 'No PDF to export');
			return;
		}

		try {
			let pdfBytes: Uint8Array;
			let originalName: string;

			if (typeof currentFile === 'string') {
				console.log('Fetching PDF data from URL for LPDF export:', currentFile);
				const response = await fetch(currentFile);
				if (!response.ok) {
					throw new Error(`Failed to fetch PDF: ${response.statusText}`);
				}
				const arrayBuffer = await response.arrayBuffer();
				pdfBytes = new Uint8Array(arrayBuffer);
				originalName = extractFilenameFromUrl(currentFile).replace(/\.pdf$/i, '');
			} else {
				const arrayBuffer = await currentFile.arrayBuffer();
				pdfBytes = new Uint8Array(arrayBuffer);
				originalName = currentFile.name.replace(/\.pdf$/i, '');
			}

			const success = await exportCurrentPDFAsLPDF(pdfBytes, `${originalName}.pdf`);
			if (success) {
				console.log('🎉 LPDF exported successfully');

				// Track successful LPDF export
				trackPdfExport('lpdf', $pdfState.totalPages);
			} else {
				console.log('📄 LPDF export was cancelled by user');
			}
		} catch (error) {
			console.error('LPDF export failed:', error);
			toastStore.error('Export Failed', 'LPDF export failed. Please try again.');
		}
	}

	async function handleExportDOCX() {
		if (!currentFile || !pdfViewer) {
			toastStore.warning('No PDF', 'No PDF to export');
			return;
		}

		try {
			let pdfBytes: Uint8Array;
			let originalName: string;

			if (typeof currentFile === 'string') {
				console.log('Fetching PDF data from URL for DOCX export:', currentFile);
				const response = await fetch(currentFile);
				if (!response.ok) {
					throw new Error(`Failed to fetch PDF: ${response.statusText}`);
				}
				const arrayBuffer = await response.arrayBuffer();
				pdfBytes = new Uint8Array(arrayBuffer);
				originalName = extractFilenameFromUrl(currentFile).replace(/\.pdf$/i, '');
			} else {
				const arrayBuffer = await currentFile.arrayBuffer();
				pdfBytes = new Uint8Array(arrayBuffer);
				originalName = currentFile.name.replace(/\.pdf$/i, '');
			}

			// Create annotated PDF first (same process as handleExportPDF)
			const exporter = new PDFExporter();
			exporter.setOriginalPDF(pdfBytes);

			// Export all pages with annotations
			console.log('Creating annotated PDF for DOCX export with', $pdfState.totalPages, 'pages');

			for (let pageNum = 1; pageNum <= $pdfState.totalPages; pageNum++) {
				console.log(`Processing page ${pageNum} for DOCX export...`);

				// Check if this page has any annotations
				const hasAnnotations = await pdfViewer.pageHasAnnotations(pageNum);

				// Create merged canvas for all pages (including annotations if present)
				console.log(
					`Page ${pageNum} has annotations: ${hasAnnotations}. Creating merged canvas...`
				);
				const mergedCanvas = await pdfViewer.getMergedCanvasForPage(pageNum);
				if (mergedCanvas) {
					exporter.setPageCanvas(pageNum, mergedCanvas);
					console.log(`Added merged canvas for page ${pageNum} to DOCX export`);
				} else {
					console.log(`Failed to create merged canvas for page ${pageNum}`);
				}
			}

			// Get the annotated PDF bytes
			const annotatedPdfBytes = await exporter.exportToPDF();
			console.log('Annotated PDF created for DOCX conversion, size:', annotatedPdfBytes.length);

			// Now convert the annotated PDF to DOCX
			const success = await exportCurrentPDFAsDocx(annotatedPdfBytes, `${originalName}.pdf`);
			if (success) {
				console.log('🎉 DOCX exported successfully with annotations');

				// Track successful DOCX export
				trackPdfExport('docx', $pdfState.totalPages, annotatedPdfBytes.length);
			} else {
				console.log('📄 DOCX export was cancelled by user');
			}
		} catch (error) {
			console.error('DOCX export failed:', error);
			toastStore.error('Export Failed', 'DOCX export failed. Please try again.');
		}
	}

	function handleToggleThumbnails(show: boolean) {
		showThumbnails = show;
	}

	function triggerFileInput() {
		fileInput?.click();
	}

	function handlePageSelect(pageNumber: number) {
		pdfViewer?.goToPage(pageNumber);
	}

	function handleFullscreenChange() {
		isFullscreen = !!document.fullscreenElement;
		// Exit presentation mode when fullscreen is exited
		if (!document.fullscreenElement && presentationMode) {
			presentationMode = false;
		}
	}

	function handleViewFromLink() {
		showUrlInput = true;
		urlError = '';
		urlInput = '';
	}

	function handleUrlSubmit() {
		const trimmedUrl = urlInput.trim();
		if (!trimmedUrl) {
			urlError = 'Please enter a URL';
			return;
		}

		if (!isValidPdfUrl(trimmedUrl)) {
			urlError = 'Please enter a valid URL starting with http:// or https://';
			return;
		}

		// Navigate to the new PDF route structure
		goto(`/pdf/${encodeURIComponent(trimmedUrl)}`);
	}

	function handleUrlCancel() {
		showUrlInput = false;
		urlInput = '';
		urlError = '';
	}

	function handleUrlKeydown(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			try {
				event.preventDefault();
			} catch (e) {
				// Ignore passive event listener errors
			}
			handleUrlSubmit();
		} else if (event.key === 'Escape') {
			try {
				event.preventDefault();
			} catch (e) {
				// Ignore passive event listener errors
			}
			handleUrlCancel();
		}
	}

	async function handleCreateBlankPDF() {
		try {
			console.log('Creating blank PDF...');
			const blankPdfFile = await createBlankPDF();
			console.log('Blank PDF created:', blankPdfFile.name, blankPdfFile.size, 'bytes');

			console.log('Storing blank PDF and navigating to pdf-upload route');

			// Use new IndexedDB storage system
			const result = await storeUploadedFile(blankPdfFile);

			if (result.success && result.id) {
				// Navigate with the file ID
				goto(`/pdf-upload?fileId=${result.id}`);
			} else {
				toastStore.error('Storage Error', 'Failed to store blank PDF. Please try again.');
			}
		} catch (error) {
			console.error('Failed to create blank PDF:', error);
			toastStore.error('PDF Creation Error', 'Failed to create blank PDF. Please try again.');
		}
	}

	function handleDropboxImport() {
		if (dropboxChooser) {
			isDropboxLoading = true;
			dropboxChooser.openDropboxChooser();
		}
	}
	function handleDropboxFileSelected(
		event: CustomEvent<{ url: string; fileName: string; fileSize: number }>
	) {
		const { url, fileName, fileSize } = event.detail;
		console.log('Dropbox file selected:', { url, fileName, fileSize });
		isDropboxLoading = false;

		// Fix Dropbox URL to ensure it's a direct download link with proper CORS support
		const fixedUrl = fixDropboxUrl(url);
		console.log('Fixed Dropbox URL:', { original: url, fixed: fixedUrl });

		// Navigate to the PDF viewer with the fixed Dropbox URL
		const encodedUrl = encodeURIComponent(fixedUrl);
		goto(`/pdf/${encodedUrl}`);
	}

	function handleDropboxCancel() {
		console.log('Dropbox import cancelled by user');
		isDropboxLoading = false;
	}

	function handleDropboxError(event: CustomEvent<{ message: string }>) {
		const { message } = event.detail;
		console.error('Dropbox import error:', message);
		isDropboxLoading = false;
		toastStore.error('Dropbox Error', message);
	}

	// Enhanced onMount with comprehensive file loading
	onMount(() => {
		if (import.meta.env.DEV) {
			console.log('[onMount] Component mounted - setting up comprehensive file loading');
		}
		document.addEventListener('fullscreenchange', handleFullscreenChange);

		// Strategy 1: Immediate checks (Tauri only)
		if (isTauri) {
			if (import.meta.env.DEV) {
				console.log('Starting immediate file checks...');
			}
			checkForPendingFiles();
			checkFileAssociations();
		}

		// Strategy 2: Event listeners (Tauri only)
		let unlistenFileOpened: Promise<() => void>;
		let unlistenStartupReady: Promise<() => void>;
		let unlistenDebug: Promise<() => void>;

		if (isTauri) {
			if (import.meta.env.DEV) {
				console.log('Setting up event listeners...');
			}

			unlistenFileOpened = listen('file-opened', (event) => {
				if (import.meta.env.DEV) {
					console.log('*** FILE-OPENED EVENT RECEIVED ***');
					console.log('Event payload:', event.payload);
				}
				handleFileFromCommandLine(event.payload as string);
			});

			unlistenStartupReady = listen('startup-file-ready', (event) => {
				if (import.meta.env.DEV) {
					console.log('*** STARTUP-FILE-READY EVENT RECEIVED ***');
					console.log('Event payload:', event.payload);
				}
				handleFileFromCommandLine(event.payload as string);
			});

			unlistenDebug = listen('debug-info', (event) => {
				if (import.meta.env.DEV) {
					console.log('TAURI DEBUG:', event.payload);
				}
			});
		}

		// Signal that frontend is ready to receive events
		if (isTauri) {
			if (import.meta.env.DEV) {
				console.log('Signaling frontend is ready...');
			}
			invoke('frontend_ready')
				.then(() => {
					if (import.meta.env.DEV) {
						console.log('Frontend ready signal sent');
					}
				})
				.catch(console.error);
		}

		if (import.meta.env.DEV) {
			console.log('✅ All file loading strategies initialized');
		}

		return () => {
			if (import.meta.env.DEV) {
				console.log('[onDestroy] Cleaning up file loading systems');
			}
			document.removeEventListener('fullscreenchange', handleFullscreenChange);

			// Clean up all event listeners
			if (unlistenFileOpened) unlistenFileOpened.then((fn) => fn()).catch(console.error);
			if (unlistenStartupReady) unlistenStartupReady.then((fn) => fn()).catch(console.error);
			if (unlistenDebug) unlistenDebug.then((fn) => fn()).catch(console.error);
		};
	});
</script>

<svelte:window
	use:keyboardShortcuts={{
		pdfViewer,
		showShortcuts,
		showThumbnails,
		focusMode,
		presentationMode,
		onShowShortcutsChange: (value) => (showShortcuts = value),
		onShowThumbnailsChange: (value) => (showThumbnails = value),
		onFocusModeChange: (value) => (focusMode = value),
		onPresentationModeChange: (value) => {
			presentationMode = value;
			if (value) {
				document.documentElement.requestFullscreen?.();
			} else {
				document.exitFullscreen?.();
			}
		},
		onFileUploadClick: handleFileUploadClick,
		onStampToolClick: handleStampToolClick,
		onDownloadClick: handleExportPDF
	}}
	on:keydown={handlePageSpecificKeys}
	on:wheel|nonpassive|preventDefault={handleWheel}
/>

<main
	class="w-screen h-screen relative overflow-hidden"
	class:drag-over={dragOver}
	on:drop={handleDrop}
	on:dragover={handleDragOver}
	on:dragenter={handleDragEnter}
	on:dragleave={handleDragLeave}
>
	{#if !focusMode && !presentationMode}
		<Toolbar
			onFileUpload={handleFileUpload}
			onPreviousPage={() => pdfViewer?.previousPage()}
			onNextPage={() => pdfViewer?.nextPage()}
			onZoomIn={() => pdfViewer?.zoomIn()}
			onZoomOut={() => pdfViewer?.zoomOut()}
			onResetZoom={() => pdfViewer?.resetZoom()}
			onFitToWidth={() => pdfViewer?.fitToWidth()}
			onFitToHeight={() => pdfViewer?.fitToHeight()}
			onExportPDF={handleExportPDF}
			onExportLPDF={handleExportLPDF}
			onExportDOCX={handleExportDOCX}
			{showThumbnails}
			onToggleThumbnails={handleToggleThumbnails}
			{presentationMode}
			onPresentationModeChange={(value) => {
				presentationMode = value;
				if (value) {
					enterFullscreen();
				} else if (document.fullscreenElement) {
					exitFullscreen();
				}
			}}
		/>
	{/if}

	<div class="w-full h-full" class:pt-12={!focusMode && !presentationMode}>
		{#if showWelcome}
			<!-- ── WELCOME / LANDING SCREEN ── -->
			<div class="h-full flex flex-row">
				<!-- Left Sidebar -->
				<aside
					class="sidebar-left hidden sm:flex flex-col w-16 lg:w-60 bg-white/60 dark:bg-gray-900/60 backdrop-blur-xl border-r border-charcoal/10 dark:border-gray-700/50 h-full shrink-0 transition-all duration-300"
				>
					<!-- Logo -->
					<div
						class="flex items-center justify-center lg:justify-start gap-2 px-3 py-5 border-b border-charcoal/10 dark:border-gray-700/50"
					>
						<span
							class="text-2xl font-bold text-charcoal dark:text-gray-100 select-none"
							style="font-family: 'Georgia', serif;">λ</span
						>
						<span
							class="hidden lg:block text-sm font-semibold text-charcoal dark:text-gray-200 tracking-wide"
							>Lambda Mark</span
						>
					</div>
					<!-- Import button in sidebar -->
					<div class="p-3">
						<button
							on:click={triggerFileInput}
							class="w-full flex items-center justify-center lg:justify-start gap-2 px-3 py-2.5 rounded-xl text-white font-medium text-sm transition-all duration-200 hover:shadow-lg active:scale-95"
							style="background-color: var(--primary);"
							title="Import PDF"
						>
							<svg
								xmlns="http://www.w3.org/2000/svg"
								class="w-4 h-4 shrink-0"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								stroke-width="2"
								stroke-linecap="round"
								stroke-linejoin="round"
							>
								<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
								<polyline points="17 8 12 3 7 8" />
								<line x1="12" y1="3" x2="12" y2="15" />
							</svg>
							<span class="hidden lg:inline">Import PDF</span>
						</button>
					</div>
				</aside>

				<!-- Main welcome content -->
				<div class="flex-1 flex items-center justify-center">
					<div class="text-center max-w-lg mx-auto px-6">
						<!-- Logo -->
						<div class="mb-6 animate-bounce-soft">
							<span
								class="text-8xl font-bold select-none"
								style="font-family: 'Georgia', serif; line-height: 1; color: var(--primary);"
								>λ</span
							>
						</div>
						<h1 class="text-3xl font-bold mb-2" style="color: var(--text-dark);">Lambda Mark</h1>
						<p class="mb-8 text-base" style="color: var(--text-light);">
							Annotate, mark up, and share PDFs with precision.
						</p>

						<!-- Primary Import Button -->
						<button
							on:click={triggerFileInput}
							class="inline-flex items-center gap-3 px-8 py-4 rounded-2xl text-white font-semibold text-lg shadow-lg hover:shadow-xl transition-all duration-200 hover:scale-[1.03] active:scale-[0.97] mb-4"
							style="background: linear-gradient(135deg, var(--primary), var(--primary-dark));"
							id="import-pdf-btn"
						>
							<svg
								xmlns="http://www.w3.org/2000/svg"
								class="w-6 h-6"
								viewBox="0 0 24 24"
								fill="none"
								stroke="currentColor"
								stroke-width="2.5"
								stroke-linecap="round"
								stroke-linejoin="round"
							>
								<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
								<polyline points="14 2 14 8 20 8" />
								<line x1="12" y1="18" x2="12" y2="12" />
								<line x1="9" y1="15" x2="15" y2="15" />
							</svg>
							Import PDF
						</button>

						<p class="text-sm" style="color: var(--text-light);">
							or drag &amp; drop a PDF, LPDF, or Markdown file here
						</p>

						<!-- Feature pills -->
						<div class="flex flex-wrap justify-center gap-2 mt-8">
							{#each ['Draw & Highlight', 'Sticky Notes', 'Text Overlay', 'Stamps & Arrows', 'Export PDF'] as feat}
								<span
									class="px-3 py-1 rounded-full text-xs font-medium"
									style="background-color: var(--primary-light); color: var(--primary-dark);"
									>{feat}</span
								>
							{/each}
						</div>
					</div>
				</div>
			</div>
		{:else}
			<!-- ── PDF VIEWER WITH THUMBNAIL SIDEBAR ── -->
			<div class="flex h-full">
				<!-- Always-visible page thumbnail sidebar -->
				<PageThumbnails
					isVisible={true}
					onPageSelect={handlePageSelect}
					onImportClick={triggerFileInput}
				/>

				<!-- Center PDF canvas -->
				<div class="flex-1 min-w-0">
					<PDFViewer bind:this={pdfViewer} pdfFile={currentFile} {presentationMode} />
				</div>
			</div>
		{/if}
	</div>

	<DragOverlay {dragOver} />

	<Footer
		{focusMode}
		{presentationMode}
		showGithubLink={true}
		{getFormattedVersion}
		on:helpClick={() => (showShortcuts = true)}
	/>
</main>

<KeyboardShortcuts bind:isOpen={showShortcuts} on:close={() => (showShortcuts = false)} />
<TemplatePicker bind:isOpen={showTemplatePicker} on:close={() => (showTemplatePicker = false)} />
<DebugPanel bind:isVisible={showDebugPanel} />

<!-- Dropbox Chooser Component -->
<DropboxChooser
	bind:this={dropboxChooser}
	on:fileSelected={handleDropboxFileSelected}
	on:cancel={handleDropboxCancel}
	on:error={handleDropboxError}
/>

<!-- Hidden file input -->
<input
	bind:this={fileInput}
	type="file"
	accept=".pdf,.lpdf,.md,.markdown"
	multiple={false}
	class="hidden"
	id="pdf-file-input"
	on:change={(event) => {
		const input = event.target as HTMLInputElement;
		if (input.files && input.files.length > 0) {
			handleFileUpload(input.files);
			// Reset so same file can be re-selected
			input.value = '';
		}
	}}
/>

<GlobalStyles />
