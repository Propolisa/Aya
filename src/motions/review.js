// The reviews as the Library shows them, from the document and Global: by clip key, and every thread.
import { computed } from 'vue';
import { state } from '@/aya.js';
import { reviewsOf } from './review.commands.js';

export const reviews = computed(() => reviewsOf(state.value.reviews));
export const threads = computed(() => Object.values(reviews.value).flatMap((r) => r.threads).sort((a, b) => a.at.localeCompare(b.at)));
