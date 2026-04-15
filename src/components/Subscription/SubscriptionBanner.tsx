import { useSubscriptionStore } from '../../stores/subscriptionStore'

export function SubscriptionBanner() {
  const level = useSubscriptionStore((s) => s.level)

  return (
    <div className="flex items-center gap-2 px-3 py-1.5 text-xs">
      {/* Status badge */}
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-green-400/20 text-green-600 dark:text-green-400 font-medium">
        <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
          <path
            fillRule="evenodd"
            d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
            clipRule="evenodd"
          />
        </svg>
        {level === 'pro' ? 'Pro（免费开放）' : 'Free'}
      </span>

      {/* Upgrade prompt placeholder — hidden in V2.0 since all users are Pro */}
      {level === 'free' && (
        <button className="text-blue-500 dark:text-blue-400 hover:underline cursor-pointer">
          升级 Pro
        </button>
      )}
    </div>
  )
}
