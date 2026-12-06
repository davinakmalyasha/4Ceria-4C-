'use client';

import { useActionState } from 'react';
import { PasswordField } from '@/components/forms/PasswordField';
import { register, type RegisterState } from './actions';

/**
 * The registration form.
 *
 * The previous keeps six fields in `useState` and posts an object. Here the form
 * is UNCONTROLLED and posts its `FormData` to a server action — the same six
 * fields, the same names, the same attributes, so the markup the baseline
 * describes is unchanged.
 */
export function RegisterForm() {
    const [state, action, pending] = useActionState<RegisterState, FormData>(register, { error: '' });

    return (
        <form className="space-y-5" action={action}>
            {state.error !== '' && (
                <div role="alert" className="p-3 rounded-lg bg-red-50 text-red-600 text-sm border border-red-200">
                    {state.error}
                </div>
            )}

            <div className="grid grid-cols-2 gap-4">
                <div>
                    <label htmlFor="register-name" className="block text-sm font-medium text-gray-700">Full Name</label>
                    <input id="register-name" type="text" name="name" autoComplete="name" required maxLength={255} className="mt-1 block w-full px-3 py-2.5 border border-gray-300 rounded-lg shadow-sm focus:ring-[#FF2D20]/50 focus:border-[#FF2D20] sm:text-sm bg-white/50" />
                </div>
                <div>
                    <label htmlFor="register-username" className="block text-sm font-medium text-gray-700">Username</label>
                    <input id="register-username" type="text" name="username" autoComplete="username" required maxLength={255} className="mt-1 block w-full px-3 py-2.5 border border-gray-300 rounded-lg shadow-sm focus:ring-[#FF2D20]/50 focus:border-[#FF2D20] sm:text-sm bg-white/50" />
                </div>
            </div>

            <div>
                <label htmlFor="register-email" className="block text-sm font-medium text-gray-700">Email address</label>
                <input id="register-email" type="email" name="email" autoComplete="email" autoCapitalize="none" required maxLength={255} className="mt-1 block w-full px-3 py-2.5 border border-gray-300 rounded-lg shadow-sm focus:ring-[#FF2D20]/50 focus:border-[#FF2D20] sm:text-sm bg-white/50" />
            </div>

            <div>
                <span className="block text-sm font-medium text-gray-700">Account Type</span>
                <input type="hidden" name="role_type" value="user" />
                <p className="mt-1 block w-full rounded-lg border border-gray-200 bg-neutral-50 px-3 py-2.5 text-sm text-gray-600" aria-label="Account type: User, looking for services">
                    User (Looking for Services)
                </p>
            </div>

            <div className="grid grid-cols-2 gap-4">
                <div>
                    <label htmlFor="register-password" className="block text-sm font-medium text-gray-700">Password</label>
                    <PasswordField
                        id="register-password"
                        name="password"
                        showStrength
                        inputClassName="mt-1 block w-full px-3 py-2.5 border border-gray-300 rounded-lg shadow-sm focus:ring-[#FF2D20]/50 focus:border-[#FF2D20] sm:text-sm bg-white/50"
                    />
                </div>
                <div>
                    <label htmlFor="register-confirm" className="block text-sm font-medium text-gray-700">Confirm Password</label>
                    <PasswordField
                        id="register-confirm"
                        name="password_confirmation"
                        placeholder="Repeat the password"
                        inputClassName="mt-1 block w-full px-3 py-2.5 border border-gray-300 rounded-lg shadow-sm focus:ring-[#FF2D20]/50 focus:border-[#FF2D20] sm:text-sm bg-white/50"
                    />
                </div>
            </div>

            <div>
                <button type="submit" disabled={pending} className="w-full flex justify-center py-3 px-4 border border-transparent rounded-xl shadow-sm text-sm font-bold text-white bg-neutral-900 hover:bg-neutral-800 active:scale-[0.98] transition-all disabled:opacity-50">
                    {pending ? 'Creating account...' : 'Register'}
                </button>
            </div>
        </form>
    );
}
