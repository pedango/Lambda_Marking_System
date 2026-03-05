<script lang="ts">
	import { annotationHistory } from '$lib/stores/annotationStore';
	import { pdfState } from '$lib/stores/drawingStore';

	export let visible = false;
	export let onClose: () => void;

	function goToPage(page: number) {
		pdfState.update((s) => ({ ...s, currentPage: page }));
	}
</script>

{#if visible}
	<div class="fixed left-4 top-20 bottom-4 w-72 z-40">
		<div
			class="h-full flex flex-col bg-white dark:bg-gray-900 rounded-2xl shadow-xl border border-gray-200 dark:border-gray-700 overflow-hidden"
		>
			<div
				class="px-3 py-2 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between"
			>
				<span class="text-sm font-semibold text-charcoal dark:text-gray-100"
					>Annotation History</span
				>
				<button class="text-xs text-slate hover:text-blue-600" on:click={onClose}>Close</button>
			</div>
			<div class="flex-1 overflow-y-auto text-sm">
				{#if $annotationHistory.length === 0}
					<p class="p-3 text-slate dark:text-gray-400">No annotation actions yet.</p>
				{:else}
					{#each [...$annotationHistory].reverse() as action}
						<button
							class="w-full text-left px-3 py-2 hover:bg-blue-50 dark:hover:bg-blue-900/20 border-b border-gray-100 dark:border-gray-800"
							on:click={() => goToPage(action.pageNumber)}
						>
							<div class="flex justify-between mb-0.5">
								<span class="font-medium text-charcoal dark:text-gray-100 capitalize">
									{action.kind} ({action.type})
								</span>
								<span class="text-[11px] text-slate dark:text-gray-500">
									p.{action.pageNumber}
								</span>
							</div>
							<div class="text-[11px] text-slate dark:text-gray-400 line-clamp-2">
								{action.summary}
							</div>
						</button>
					{/each}
				{/if}
			</div>
		</div>
	</div>
{/if}