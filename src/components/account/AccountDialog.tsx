import React, { useEffect, useState } from 'react';
import { Lock, User } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { Dialog } from '../ui/Dialog';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { ErrorMessage } from '../ui/ErrorMessage';
import { NewPasswordForm } from '../auth/ResetPasswordScreen';
import { DISPLAY_NAME_MAX_LENGTH, isValidDisplayName, normalizeDisplayName } from '../../lib/authValidation';
import { getDisplayName, updateDisplayName } from '../../services/teamService';

export const AccountDialog: React.FC<{ isOpen: boolean; onClose: () => void }> = ({ isOpen, onClose }) => {
  const { user, deleteAccount } = useAuth();
  const { t } = useLanguage();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const userId = user?.id ?? null;

  useEffect(() => {
    if (!isOpen || !userId) return;
    setError(null);
    setNotice(null);
    setShowPassword(false);
    setShowDelete(false);
    setDeletePassword('');
    let active = true;
    void getDisplayName(userId).then((res) => {
      if (active && res.data) setName(res.data);
    });
    return () => {
      active = false;
    };
  }, [isOpen, userId]);

  const saveName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId) return;
    if (!isValidDisplayName(name)) return setError(t('auth.errors.nameRequired'));
    if (!navigator.onLine) return setError(t('auth.needsInternet'));
    setIsBusy(true);
    setError(null);
    const res = await updateDisplayName(userId, normalizeDisplayName(name));
    setIsBusy(false);
    if (res.error) setError(t('auth.errors.generic'));
    else setNotice(t('account.nameSaved'));
  };

  const confirmDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!navigator.onLine) return setError(t('auth.needsInternet'));
    setIsDeleting(true);
    setError(null);
    setNotice(null);
    const res = await deleteAccount(deletePassword);
    setIsDeleting(false);
    // On success the app has already gone back to the sign-in screen.
    if (res.error) setError(t(res.error));
  };

  return (
    <Dialog isOpen={isOpen} onClose={onClose} title={t('account.title')} description={user?.email ?? undefined}>
      <div className="space-y-5">
        {error && <ErrorMessage variant="error" message={error} onDismiss={() => setError(null)} />}
        {notice && <ErrorMessage variant="success" message={notice} onDismiss={() => setNotice(null)} />}
        <form onSubmit={saveName} className="space-y-3">
          <Input
            label={t('account.nameLabel')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={DISPLAY_NAME_MAX_LENGTH}
            autoComplete="name"
            leftIcon={<User className="w-4 h-4" />}
          />
          <Button type="submit" variant="secondary" fullWidth isLoading={isBusy}>
            {t('account.saveName')}
          </Button>
        </form>

        <div className="pt-4 border-t border-zinc-800 space-y-3">
          {showPassword ? (
            <NewPasswordForm
              submitLabel={t('auth.savePassword')}
              onSaved={() => {
                setShowPassword(false);
                setNotice(t('account.passwordChanged'));
              }}
            />
          ) : (
            <Button variant="outline" fullWidth onClick={() => setShowPassword(true)}>
              {t('account.changePassword')}
            </Button>
          )}
        </div>

        <div className="pt-4 border-t border-zinc-800 space-y-3">
          {showDelete ? (
            <form onSubmit={confirmDelete} className="space-y-3">
              <p className="text-sm font-semibold text-red-400">{t('account.deleteTitle')}</p>
              <p className="text-sm text-zinc-300">{t('account.deleteWarning')}</p>
              <Input
                label={t('account.deletePasswordLabel')}
                type="password"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                autoComplete="current-password"
                leftIcon={<Lock className="w-4 h-4" />}
                helperText={t('account.deleteNoPasswordHint')}
              />
              <Button type="submit" variant="danger" fullWidth isLoading={isDeleting}>
                {t('account.deleteConfirm')}
              </Button>
              <Button type="button" variant="ghost" fullWidth onClick={() => setShowDelete(false)} disabled={isDeleting}>
                {t('account.deleteCancel')}
              </Button>
            </form>
          ) : (
            <Button variant="ghost" fullWidth className="text-red-400" onClick={() => setShowDelete(true)}>
              {t('account.deleteAccount')}
            </Button>
          )}
          <p className="text-xs text-zinc-500 text-center">
            <a href="/privacy" target="_blank" rel="noopener" className="underline">
              {t('account.privacyPolicy')}
            </a>
          </p>
        </div>
      </div>
    </Dialog>
  );
};
