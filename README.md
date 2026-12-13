# Vortex Cart Ride

Hello! Welcome to the Vortex cart ride template repo! Here, you'll have a template for making your own cart rides in [Vortex](https://playvortex.io). 

Suggested First Steps: Open the template in Vortex Studio and play it. Then review the config and tweak any settings you may wish to have. 

Feature sets:
- **Semi-realistic physics.**
  - Gravity speeds the cart up and slows it down.
  - The wheels grip only as hard as they press on the rails.
  - Every hill and turn has maximum g-force calculated, allowing you to adjust the point of which you'd want the cart to come of the track.
  - Going too fast over a hilltop makes the cart fly, and it has to land with its wheels on the rails perfectly in order to not disrail.
  - Going too fast around a turn can make the car "rock" onto two wheels.
  - Too much power spins the wheels, and too much brake locks them.
  - Carts can bump each other.
  - A crashed cart gets handed over to the native vortex physics engine, and it will fall.
- **Obstacles fling you.** - Coded obstacles can fling the carts.
- **Consistent cart positioning.** The server simulates the carts. Each player's client draws them a moment behind it, gliding between updates at the full frame rate, so nothing jitters.
- **Nothing is hard-coded.** Practically nothing's hard coded, the config can be adjusted in /ride/Settings.module.luau 

## Play the template

1. Download this repository (Code > Download ZIP) and unzip it.
2. Copy `Cart Ride Template.vrtx`
3. Open your copy in Vortex Studio.
4. Press **Play**, walk to the glowing Ride Button and press E.
5. That's it! Feel free to test it or adjust the config.

## What's in this repo

| | |
|---|---|
| `Cart Ride Template.vrtx` | the base template example |
| [ride/](ride) | the ride's scripts and the default settings |
| [build.mjs](build.mjs) | full track generator - allows you to place custom points and generate track from it |
| [config/](config) | what the generator builds the track from |
| [settings.mjs](settings.mjs) | adds new settings to your place's Settings when you generate |
| [lib/](lib) | reads and writes `.vrtx` files (see [the format](#the-vrtx-format)) |
| [test/](test) | the tests |

