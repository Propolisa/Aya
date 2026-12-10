<script setup>
import { computed } from 'vue';
import { Check, PlusCircle } from '@lucide/vue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Separator } from '@/components/ui/separator';

const props = defineProps({ title: { type: String, required: true }, options: { type: Array, required: true } });
const model = defineModel({ type: Array, default: () => [] });
const picked = computed(() => new Set(model.value));
const toggle = (v) => { model.value = picked.value.has(v) ? model.value.filter((x) => x !== v) : [...model.value, v]; };
</script>

<template>
  <Popover>
    <PopoverTrigger as-child>
      <Button variant="ghost" size="xs" class="h-row rounded-widget bg-widget px-2 text-ui font-normal hover:bg-widget-hover">
        <PlusCircle class="size-3" />{{ title }}
        <template v-if="picked.size">
          <Separator orientation="vertical" class="mx-0.5 h-3" />
          <Badge v-if="picked.size > 2" variant="secondary" class="h-4 rounded-sm px-1 text-ui-sm font-normal">{{ picked.size }} selected</Badge>
          <Badge v-for="v in model" v-else :key="v" variant="secondary" class="h-4 rounded-sm px-1 text-ui-sm font-normal">{{ v }}</Badge>
        </template>
      </Button>
    </PopoverTrigger>
    <PopoverContent class="w-[240px] p-0" align="start">
      <Command>
        <CommandInput :placeholder="title" />
        <CommandList>
          <CommandEmpty>None found.</CommandEmpty>
          <CommandGroup>
            <CommandItem v-for="o in props.options" :key="o.value" :value="o.value" @select.prevent="toggle(o.value)">
              <div :class="['mr-2 flex size-4 items-center justify-center rounded-sm border border-primary', picked.has(o.value) ? 'bg-primary text-primary-foreground' : 'opacity-50 [&_svg]:invisible']"><Check class="size-3" /></div>
              <span class="truncate">{{ o.value }}</span>
              <span class="ml-auto font-mono text-xs text-muted-foreground">{{ o.count }}</span>
            </CommandItem>
          </CommandGroup>
          <template v-if="picked.size">
            <CommandSeparator />
            <CommandGroup><CommandItem value="clear" class="justify-center" @select="model = []">Clear</CommandItem></CommandGroup>
          </template>
        </CommandList>
      </Command>
    </PopoverContent>
  </Popover>
</template>
