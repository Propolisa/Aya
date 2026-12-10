import { z } from 'zod';
import { defineCommand } from '@/core/commands.js';
import { phoneOpen } from './phone.js';

defineCommand({ name: 'aya.use_on_phone', label: 'Use on Phone', effect: 'view',
  describe: 'Open Aya on a phone over HTTPS: a QR code of this machine\'s address, its certificate authority to install, and a check that the device trusts it',
  input: z.object({}), run: () => { phoneOpen.value = true; } });
