import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Send, Smartphone } from 'lucide-react';
import type { AdminPortalApi } from '../../admin-portal-api.js';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useConfirm } from '@/components/confirm-dialog';

type Audience = 'all' | 'phone';

const MAX_TITLE = 150;
const MAX_MESSAGE = 1000;

interface Props {
  api: AdminPortalApi;
  token: string;
  /** Called after an "everyone" notification, so the list below shows it. */
  onSent: () => void;
}

/**
 * Sends a push notification to the TTII mobile apps. "Everyone" also adds it
 * to the Notifications list inside the app; "One phone number" is a test that
 * only goes to that person's phone.
 */
export function SendAppNotificationCard({ api, token, onSent }: Props) {
  const confirm = useConfirm();
  const [status, setStatus] = useState<{ pushEnabled: boolean; devices: number } | null>(null);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [audience, setAudience] = useState<Audience>('phone');
  const [phone, setPhone] = useState('');
  const [sending, setSending] = useState(false);

  const loadStatus = useCallback(() => {
    void api
      .loadAppPushStatus(token)
      .then(setStatus)
      .catch(() => setStatus(null));
  }, [api, token]);
  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const canSend =
    !sending &&
    status?.pushEnabled === true &&
    title.trim() !== '' &&
    message.trim() !== '' &&
    (audience === 'all' || phone.replace(/\D/g, '').length >= 10);

  const handleSend = async () => {
    if (audience === 'all') {
      const ok = await confirm({
        title: 'Send to everyone?',
        description: `This goes to ${status?.devices ?? 0} phone(s) right away and is added to the Notifications list in the app. It can't be unsent.`,
        confirmText: 'Send',
      });
      if (!ok) return;
    }

    setSending(true);
    try {
      const result = await api.sendAppNotification(token, {
        title: title.trim(),
        message: message.trim(),
        audience,
        ...(audience === 'phone' ? { phone } : {}),
      });
      const parts = [`Sent to ${result.sent} of ${result.devices} phone(s).`];
      if (result.cleared > 0) {
        parts.push(`${result.cleared} phone(s) were removed from the list: they have an old app version or no longer have the app.`);
      }
      if (result.failed > result.cleared) parts.push(`${result.failed - result.cleared} failed; try again later.`);
      toast.success(parts.join(' '));
      setTitle('');
      setMessage('');
      loadStatus();
      if (audience === 'all') onSent();
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Could not send the notification.');
    } finally {
      setSending(false);
    }
  };

  return (
    <Card>
      <CardContent className="space-y-4 p-4">
        <div className="flex items-start gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-blue-100">
            <Smartphone className="size-4 text-blue-600" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-gray-900">Send a notification to the mobile app</h2>
            <p className="text-xs text-gray-500">
              {status === null
                ? 'Checking push notification setup...'
                : status.pushEnabled
                  ? `${status.devices} phone(s) can receive notifications. Phones get them after updating to the latest app and logging in.`
                  : "Push notifications aren't set up on the server yet."}
            </p>
          </div>
        </div>

        <div className="grid gap-3">
          <div>
            <Label htmlFor="app-notification-title">Title</Label>
            <Input
              id="app-notification-title"
              value={title}
              maxLength={MAX_TITLE}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Exam timetable published"
            />
          </div>
          <div>
            <Label htmlFor="app-notification-message">Message</Label>
            <textarea
              id="app-notification-message"
              className="flex min-h-[90px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              value={message}
              maxLength={MAX_MESSAGE}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="What should students see?"
            />
            <p className="mt-1 text-right text-[11px] text-gray-400">
              {message.length}/{MAX_MESSAGE}
            </p>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-gray-900">Send to</legend>
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="app-notification-audience" checked={audience === 'phone'} onChange={() => setAudience('phone')} />
              One phone number (to test first)
            </label>
            {audience === 'phone' ? (
              <Input
                aria-label="Mobile number"
                inputMode="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="10-digit mobile number"
                className="max-w-xs"
              />
            ) : null}
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="app-notification-audience" checked={audience === 'all'} onChange={() => setAudience('all')} />
              Everyone with the app (also added to the app's Notifications list)
            </label>
          </fieldset>
        </div>

        <div className="flex justify-end">
          <Button onClick={() => { void handleSend(); }} disabled={!canSend}>
            <Send className="mr-2 size-4" />
            {sending ? 'Sending...' : 'Send'}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
