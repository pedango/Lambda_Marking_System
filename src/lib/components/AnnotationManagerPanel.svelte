<script lang="ts">
	import { allAnnotations } from '$lib/stores/annotationStore';
	import { pdfState } from '$lib/stores/drawingStore';

	export let visible = false;
	export let onClose: () => void;

	let search = '';
	let filterKind: string = 'all';

	function goTo(annotationId: string, page: number) {
		pdfState.update((s) => ({ ...s, currentPage: page }));
	}

	$: filtered = $allAnnotations.filter((a) => {
		if (filterKind !== 'all' && a.kind !== filterKind) return false;
		if (!search.trim()) return true;
		const hay = JSON.stringify(a.metadata ?? {}).toLowerCase();
		return hay.includes(search.toLowerCase());
	});
</script>
  
  {#if visible}
    <div class="fixed right-4 top-20 bottom-4 w-80 z-40">
      <div class="h-full flex flex-col bg-white dark:bg-gray-900 rounded-2xl shadow-xl border border-gray-200 dark:border-gray-700 overflow-hidden">
        <div class="px-3 py-2 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between gap-2">
          <span class="text-sm font-semibold text-charcoal dark:text-gray-100">Annotations</span>
          <button class="text-xs text-slate hover:text-blue-600" on:click={onClose}>Close</button>
        </div>
        <div class="px-3 py-2 border-b border-gray-200 dark:border-gray-700 space-y-2">
          <input
            class="w-full px-2 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-charcoal dark:text-gray-100"
            placeholder="Search in comments, links…"
            bind:value={search}
          />
          <select
            class="w-full px-2 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-charcoal dark:text-gray-100"
            bind:value={filterKind}
          >
            <option value="all">All types</option>
            <option value="highlight">Highlight</option>
            <option value="underline">Underline</option>
            <option value="strikethrough">Strikethrough</option>
            <option value="text">Text</option>
            <option value="sticky-note">Sticky notes</option>
            <option value="arrow">Arrows</option>
            <option value="stamp">Stamps</option>
          </select>
        </div>
        <div class="flex-1 overflow-y-auto text-xs">
          {#if filtered.length === 0}
            <p class="p-3 text-slate dark:text-gray-400">No annotations match.</p>
          {:else}
            {#each filtered as ann}
              <button
                class="w-full text-left px-3 py-2 hover:bg-blue-50 dark:hover:bg-blue-900/20 border-b border-gray-100 dark:border-gray-800"
                on:click={() => goTo(ann.id, ann.pageNumber)}
              >
                <div class="flex justify-between mb-0.5">
                  <span class="font-medium text-charcoal dark:text-gray-100 capitalize">
                    {ann.kind}
                  </span>
                  <span class="text-[11px] text-slate dark:text-gray-500">
                    p.{ann.pageNumber}
                  </span>
                </div>
                {#if ann.metadata.comment}
                  <div class="text-[11px] text-slate dark:text-gray-400 line-clamp-2">
                    {ann.metadata.comment}
                  </div>
                {/if}
                {#if ann.metadata.linkUrl}
                  <div class="text-[11px] text-blue-600 dark:text-blue-400 truncate">
                    {ann.metadata.linkUrl}
                  </div>
                {/if}
              </button>
            {/each}
          {/if}
        </div>
      </div>
    </div>
  {/if}