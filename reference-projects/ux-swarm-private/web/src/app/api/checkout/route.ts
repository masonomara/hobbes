import { NextResponse } from 'next/server'
import Stripe from 'stripe'
import { createClient } from '@/lib/supabase/server'

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!)

const PACKS: Record<string, { amount_tokens: number; price: number }> = {
  '750000':  { amount_tokens: 750_000,   price: 1000  },
  '1500000': { amount_tokens: 1_500_000, price: 2000  },
  '4000000': { amount_tokens: 4_000_000, price: 5000  },
  '8000000': { amount_tokens: 8_000_000, price: 10000 },
}

export async function POST(request: Request) {
  const { pack } = await request.json() as { pack: string }
  const packConfig = PACKS[pack]
  if (!packConfig) return NextResponse.json({ error: 'Invalid pack' }, { status: 400 })

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: userData } = await supabase
    .from('users')
    .select('stripe_customer_id, is_onboarded')
    .single()

  let customerId = userData?.stripe_customer_id
  if (!customerId) {
    const customer = await stripe.customers.create({ email: user.email })
    customerId = customer.id
    await supabase.from('users').update({ stripe_customer_id: customerId })
  }

  const session = await stripe.checkout.sessions.create({
    customer: customerId,
    mode: 'payment',
    line_items: [{
      price_data: {
        currency: 'usd',
        unit_amount: packConfig.price,
        product_data: { name: `${packConfig.amount_tokens.toLocaleString()} tokens` },
      },
      quantity: 1,
    }],
    metadata: { amount_tokens: String(packConfig.amount_tokens) },
    success_url: `${process.env.NEXT_PUBLIC_SITE_URL}/account?topup=success`,
    cancel_url: userData?.is_onboarded
      ? `${process.env.NEXT_PUBLIC_SITE_URL}/account`
      : `${process.env.NEXT_PUBLIC_SITE_URL}/?onboarding=true`,
  })

  return NextResponse.json({ url: session.url })
}
