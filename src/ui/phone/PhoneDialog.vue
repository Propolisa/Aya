<script setup>
// Help > Use on Phone: the address to scan, the certificate authority to install, the steps per platform and a live
// check of this device.
import { computed, ref, watch } from 'vue';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { qrPath } from '@/lib/qr.js';
import { checkDevice, httpsHere, markDownloaded, nextStep, phone, phoneOpen, secure, standalone, urlOf } from './phone.js';

const PLATFORMS = [
  { name: 'Android', file: 'aya-ca.crt', steps: ['Download the certificate.', 'Settings > Security > Encryption and credentials > Install a certificate > CA certificate, then pick aya-ca.crt (Samsung: Settings > Security and privacy > More security settings > Install from device storage > CA certificate). Pick CA certificate, not VPN and app user certificate.',
    'Close Chrome completely (swipe it away in recent apps) and open this page again: until then Chrome keeps the warning you tapped through.'],
    install: 'Chrome menu > Add to Home screen > Install.' },
  { name: 'iPhone and iPad', file: 'aya-ca.mobileconfig', steps: ['Download the profile in Safari and allow it.', 'Settings > General > VPN & Device Management: install the Aya profile.',
    'Settings > General > About > Certificate Trust Settings: turn on full trust for the Aya local CA.'], install: 'Safari: Share > Add to Home Screen.' },
];

const scheme = ref('https'), picked = ref('');
watch(phoneOpen, (open) => open && checkDevice(), { immediate: true });
const info = computed(() => phone.info);
const host = computed(() => picked.value || info.value.ips[0] || location.hostname);
const url = computed(() => urlOf(scheme.value, host.value, scheme.value === 'https' ? info.value.httpsPort : info.value.httpPort));
const qr = computed(() => qrPath(url.value));
const named = computed(() => [info.value.machine, `${info.value.machine}.local`].map((h) => urlOf('https', h, info.value.httpsPort)));
const step = computed(nextStep);
const checks = computed(() => [['Secure context', secure()], ['Certificate trusted', phone.trusted], ['WebGPU', phone.webgpu], ['Installed as an app', standalone]]);
const shown = (v) => (v == null ? 'checking' : v ? 'yes' : 'no');
const install = () => phone.installable?.prompt();
</script>

<template>
  <Dialog v-model:open="phoneOpen">
    <DialogContent class="bl-ui max-h-[90dvh] w-[min(560px,100%)] gap-3 overflow-y-auto bg-popover p-4 text-xs" data-phone-dialog>
      <DialogTitle class="text-sm">Use on Phone</DialogTitle>
      <DialogDescription class="text-xs text-muted-foreground">Over HTTPS with Aya's certificate trusted, a phone gets WebGPU, project storage, the camera and Install as an app.</DialogDescription>

      <section v-if="step" class="flex flex-col gap-1 rounded-sm bg-select p-2 text-text-hi" data-phone-next>
        <h3 class="m-0 text-xs font-semibold">Next: {{ step.title }}</h3>
        <span>{{ step.text }}</span>
      </section>
      <section class="grid grid-cols-2 gap-2 rounded-sm bg-secondary p-2" data-phone-checks>
        <h3 class="col-span-2 m-0 text-xs font-semibold">This device</h3>
        <div v-for="[label, value] in checks" :key="label" class="flex justify-between gap-2">
          <span>{{ label }}</span>
          <span :class="value == null ? 'text-muted-foreground' : value ? 'text-good' : 'text-fail'">{{ shown(value) }}</span>
        </div>
        <div class="col-span-2 flex flex-wrap gap-2">
          <Button size="xs" variant="secondary" @click="checkDevice">Check Again</Button>
          <Button v-if="phone.installable" size="xs" @click="install">Install Aya</Button>
          <Button v-if="info && !secure() && phone.trusted" size="xs" as="a" :href="httpsHere()">Open over HTTPS</Button>
        </div>
      </section>

      <p v-if="!info" class="m-0 text-muted-foreground">The dev server doesn't answer /api/phone: start Aya with npm run dev.</p>
      <template v-else>
        <section class="flex flex-wrap items-start gap-3">
          <svg :viewBox="`0 0 ${qr.size} ${qr.size}`" class="size-40 shrink-0 rounded-sm bg-qr-light text-qr-dark" shape-rendering="crispEdges" data-phone-qr>
            <path :d="qr.d" fill="currentColor" />
          </svg>
          <div class="flex min-w-0 flex-1 flex-col gap-1.5">
            <h3 class="m-0 text-xs font-semibold">Scan on the phone</h3>
            <ToggleGroup v-model="scheme" type="single" size="sm" class="self-start">
              <ToggleGroupItem value="https">HTTPS</ToggleGroupItem>
              <ToggleGroupItem value="http">HTTP setup</ToggleGroupItem>
            </ToggleGroup>
            <ToggleGroup v-if="info.ips.length > 1" v-model="picked" type="single" size="sm" class="self-start">
              <ToggleGroupItem v-for="ip in info.ips" :key="ip" :value="ip">{{ ip }}</ToggleGroupItem>
            </ToggleGroup>
            <a :href="url" class="font-mono break-all text-primary">{{ url }}</a>
            <span class="text-muted-foreground">By name, where the network resolves it:</span>
            <a v-for="n in named" :key="n" :href="n" class="font-mono break-all text-primary">{{ n }}</a>
            <span v-if="!info.up[scheme]" class="text-weak">The {{ scheme.toUpperCase() }} server isn't running ({{ scheme === 'https' ? 'npm run dev:https' : 'npm run dev' }}).</span>
          </div>
        </section>

        <section class="flex flex-col gap-1">
          <h3 class="m-0 text-xs font-semibold">Trust Aya's certificate</h3>
          <span class="text-muted-foreground">Once per phone. On HTTP the download works before anything is trusted.</span>
          <span class="font-mono break-all text-muted-foreground">{{ info.ca.name }}, SHA-256 {{ info.ca.fingerprint }}</span>
          <div class="grid gap-2 sm:grid-cols-2">
            <div v-for="p in PLATFORMS" :key="p.name" class="flex flex-col gap-1 rounded-sm bg-secondary p-2">
              <div class="flex items-center justify-between gap-2">
                <span class="font-semibold">{{ p.name }}</span>
                <Button size="xs" variant="outline" as="a" :href="`/ca/${p.file}`" :download="p.file" @click="markDownloaded">Download</Button>
              </div>
              <ol class="m-0 flex list-decimal flex-col gap-0.5 pl-4">
                <li v-for="s in p.steps" :key="s">{{ s }}</li>
                <li>Open the HTTPS address.</li>
              </ol>
              <span class="text-muted-foreground">Install as an app: {{ p.install }}</span>
            </div>
          </div>
          <a href="/ca/aya-ca.pem" download="aya-ca.pem" class="self-start text-primary">aya-ca.pem, for other devices</a>
        </section>
      </template>
    </DialogContent>
  </Dialog>
</template>
