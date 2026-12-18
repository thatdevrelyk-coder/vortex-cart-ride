# Vortex Cart Ride
# NOTE: AS OF NOW, THE GENERATOR WILL ONLY WORK ON MAC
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

## What's the worktree?

```
Workspace
  Track                 the rails, ties and supports (made by the generator)
  TrackPoints           the points the track is made from: move these to change its shape
  Obstacles             moving obstacles: anything in here flings carts
  Station
    RideButton          press E here for a cart
    Cart                the cart: every rider gets a copy of it
  SpawnLocation
ReplicatedStorage
  CartRide
    Settings            every number, word, colour and key the ride uses
    Testing             switches for test runs
    TrackData           the track's smooth curve (made by the generator)
    CartTrack           shared code: the track's curve and where a cart's parts go
    Obstacles           shared code: where each obstacle is at any moment
    CartControl, RideMessage, CartState   the RemoteEvents the scripts talk over
ServerScriptService
  CartRide              runs the carts
StarterGui
  CartHUD               a basic example HUD: restyle it or build your own (see The HUD)
StarterPlayerScripts
  CartHUD               reads your keys and fills in your HUD
  CartSmoother          draws the carts and obstacles smoothly and moves the camera
```

## How do I adjust the mechanics?

Everything in this table is done in Studio. Only a new track shape needs the generator.

| To change | Do this |
|---|---|
| How the cart drives, tips, flies and crashes | Edit `ReplicatedStorage.CartRide.Settings` (see [Settings](#settings)) |
| Any message, label, colour or key | `Settings`: the `Messages`, `Hud`, `Prompt`, `Leaderboard` and `Controls` groups |
| The cart's look | Edit `Workspace.Station.Cart` (see [The cart](#the-cart)) |
| The HUD | Restyle or replace `StarterGui.CartHUD` (see [The HUD](#the-hud)) |
| Where the Ride Button and spawn are | Move `Station.RideButton` and the `SpawnLocation` |
| Obstacles | Add parts or models to `Workspace.Obstacles` (see [Obstacles](#obstacles)) |
| Scenery | Build it anywhere. Carts only hit obstacles, so scenery never gets in their way |
| The track's shape | Move `Workspace.TrackPoints`, then [generate the track](#make-your-own-track) |

## Settings

`ReplicatedStorage.CartRide.Settings` is a ModuleScript that returns ONE table, grouped by what each value is for, this file essential for running any scripts

- Distances are in studs and times in seconds.
- Speeds are in studs per second.
- Forces are per unit of the cart's mass, so they work out the same as speed changes per second.
- Angles are in radians, unless the name says degrees.

A missing or misspelt setting will stop the game with an error. For example: `CartRide: Settings.Driving.Power is missing`. You'll see it in Output.

**Driving Config**

| Setting | Default | What it does |
|---|---|---|
| `Power` | 140 | how hard the motor pushes forward |
| `ReversePower` | 60 | how hard it pushes in reverse |
| `Brakes` | 150 | how hard the brakes slow the cart |
| `TopSpeed` | 60 | the motor stops pushing past this speed. Gravity doesn't stop |
| `ReverseTopSpeed` | 15 | the same, in reverse |
| `Grip` | 1 | how hard the wheels can push or brake, times how hard they press on the rails |
| `SkidGrip` | 0.7 | the same while the wheels spin or skid |
| `RollingResistance` | 0.012 | friction from the wheels rolling |
| `AirDrag` | 0.0004 | air resistance, which grows with the square of the speed |

**Tipping Config**

| Setting | Default | What it does |
|---|---|---|
| `CentreHeight` | 2.4 | the height of the cart's centre of mass above the rails. Higher tips over sooner: the tipping point is where the centre of mass passes over a rail |
| `WeightSpread` | 1.5 | how spread out the cart's weight is. More rocks more slowly |
| `Damping` | 3 | how quickly rocking dies down |
| `TwoWheelsAt` | 0.02 | how far the cart tips before only the wheels on one side grip |

**"Air" Config**

| Setting | Default | What it does |
|---|---|---|
| `LiftOff` | 4 | how hard the rails would have to pull the cart down before it flies instead |
| `MissedRails` | 0.6 | how far sideways from the rails a cart can land and still catch them |
| `BumpyLanding` | 25 | landing harder than this bounces |
| `HardLanding` | 90 | landing harder than this snaps an axle |
| `LandingBounce` | 0.3 | how much of a bumpy landing bounces back up |
| `FlangeSteer` | 10 | how quickly the wheel flanges pull a cart that landed off-centre back onto the rails |

**Crashes**

| Setting | Default | What it does |
|---|---|---|
| `BufferSmash` | 45 | hitting the end of the track faster than this crashes |
| `BufferBounce` | 0.3 | how much speed a cart keeps bouncing off the buffers |
| `CartSmash` | 55 | two carts meeting faster than this crash |
| `CartBump` | 0.4 | how much of the speed bounces back when carts bump |
| `CartLength` | 6.9 | how close two carts on the track can get |
| `WreckSmash` | 20 | hitting a crashed cart faster than this crashes you too |

**Flings** (what obstacles do)

| Setting | Default | What it does |
|---|---|---|
| `Bounce` | 2 | how fast a cart is thrown away from an obstacle, times how fast they met |
| `MinSpeed` | 30 | the slowest it is ever thrown |
| `Lift` | 0.3 | the upward speed added on top, times gravity |
| `Roll` | 4 | how much a sideways hit spins it over |
| `Grace` | 0.25 | the same obstacle can't fling a cart again for this long |
| `HitBox` | 4.4 × 6 × 7 | the size of the box obstacles hit, roughly the cart's size |
| `HitBoxAboveAxle` | 2.5 | how far the middle of that box is above the axles |

**Springs** (how the body sways)

| Setting | Default | What it does |
|---|---|---|
| `Lean` | 0.05 | how far the body leans in turns, per g sideways |
| `MaxLean` | 0.09 | the most it ever leans |
| `Pitch` | 0.0005 | how far it pitches when speeding up or braking |
| `MaxPitch` | 0.06 | the most it ever pitches |
| `Stiffness` | 120 | how stiff the springs are |
| `Damping` | 14 | how quickly the swaying dies down |

**Ride**

| Setting | Default | What it does |
|---|---|---|
| `SpawnDistance` | 8 | how far along the track new carts appear |
| `SpawnClearance` | 9 | a new cart waits until no cart is this close to where it appears |
| `AbandonTime` | 15 | an empty cart is removed after this long |
| `WreckTime` | 20 | a crashed cart is removed after this long |
| `FinishAfter` | 0.8 | a ride only counts once the cart has covered this share of the track |
| `FallLimit` | -60 | a cart that falls below this height is lost |
| `PhysicsRate` | 120 | simulation steps per second |
| `SendRate` | 30 | how many times a second the server sends the carts' motion to players |

**Prompt** (the Ride Button)

| Setting | Default |
|---|---|
| `ActionText` | `Get a cart` |
| `ObjectText` | `Vortex Cart` |
| `Distance` | 12, how close you have to stand |

**Leaderboard**: the names of the leaderboard's columns (`Rides`, `Best`, `Crashes`), and `NoBest`, what Best shows before your first finish (`-`).

**Messages**: the banner messages: `Finished`, `NewCart`, `Flung`, `TippedOver`, `OffTheEnd`, `MissedRails`, `LandedOnSide`, `AxleSnapped`, `CartCrash`, `CartRammed`, `HitWreck` and `StationBusy`.
- `{time}` in `Finished` becomes the ride's time.
- `{obstacle}` in `Flung` becomes the obstacle's name.
- A crash message is followed by `NewCart`. Smashing into the buffers at the end of the track has no message of its own, so it shows just `NewCart`.
- `ShowFor` (4) is how long a message stays up.

**Hud**

| Setting | Default | What it does |
|---|---|---|
| `Gui` | `CartHUD` | the name of the ScreenGui in `StarterGui` the HUD script fills in |
| `Airtime`, `TwoWheels`, `Wheelspin`, `Skidding` | `AIRTIME!`, `TWO WHEELS!`, `WHEELSPIN`, `SKIDDING` | what the `State` label says the cart is doing |
| `WarningColor` | yellow | the colour the `GForce` label turns past `HighG` or `LowG`. Otherwise labels keep the colour you gave them |
| `TwoWheelsAt` | 0.03 | how far the cart tips before the `State` label says `TwoWheels` |
| `HighG`, `LowG` | 3, 0.2 | the g-force turns yellow above and below these |
| `AirtimeAfter` | 0.1 | how long a cart must be in the air before it counts as airtime |
| `GForceSmoothing` | 8 | how quickly the g-force reading follows the real one |
| `JoltFade` | 6 | how quickly the kick from a bump fades from the reading |

**Controls**: `Forward`, `Back`, `NewCart` and `HopOut` are lists of keys, such as `{ Enum.KeyCode.W, Enum.KeyCode.Up }`. `Look` is the mouse button you hold to look around.

**Camera**

| Setting | Default | What it does |
|---|---|---|
| `MinZoom`, `MaxZoom` | 0.5, 60 | how close and how far the camera can be |
| `FirstPerson` | 1 | closer than this is first person |
| `ZoomStep` | 1.25 | how much each scroll zooms |
| `LookSpeed` | 0.006 | how far the camera turns per pixel the mouse moves |
| `MaxLookAngle` | 1.4 | how far it can look up or down |
| `ZoomBackSpeed` | 4 | how quickly the camera moves back out after scenery pushed it in |

**Smoothing** (how players see the carts)

| Setting | Default | What it does |
|---|---|---|
| `MinDelay`, `MaxDelay` | 0.05, 0.3 | how far behind the server carts are drawn. It adjusts to each player's connection, between these limits |
| `MaxAhead` | 0.25 | how far past the latest update a cart is drawn when updates are late |
| `MaxHold` | 20 | a correction smaller than this never draws a cart rolling backwards |
| `MaxSpin` | 45 | the fastest the wheels are drawn spinning |
| `Keep` | 1 | how much history of updates is kept |
| `ClockWindow`, `ClockEase`, `ClockJump` | 2, 0.05, 0.5 | how the player's clock follows the server's: over how long it is measured, how fast drift is corrected, and how far off it must be before it jumps |

**Obstacles**: the defaults an obstacle uses when it doesn't set its own. `SlideDistance` (12) and `SwingAngle` in degrees (60) set how far they move. `Period` (3) and `SpinPeriod` (4) set how many seconds one cycle takes.

**AutoRide** (the self-test, see [Testing](#testing-your-ride))

| Setting | Default | What it does |
|---|---|---|
| `Speed` | 32 | the speed the self-test drives at |
| `EndSpeed`, `SlowDownFor` | 8, 30 | it slows to `EndSpeed` over the last `SlowDownFor` studs |
| `Accel` | 18 | how quickly it changes speed |
| `LookAhead` | 1.2 | how many seconds ahead it checks for obstacles |
| `Margin` | 1 × 0.5 × 4 | extra room it leaves around obstacles |
| `FirstCartAfter`, `NewCartAfter`, `RamAgainAfter` | 4, 3, 2 | how long it waits before the first cart, after a crash, and before ramming again |
| `ReportEvery` | 2 | how often it reports to Output |

## The cart

`Workspace.Station.Cart` is the cart every rider gets. When the game starts, the server takes it out of the world and gives each rider a copy. Restyle it, resize it or build a new one in Studio, as long as you keep to these rules:

- **`Base`** is the cart's reference point. It sits on the track's centre line, at the height of the track points, with its front face pointing along the track. It is invisible. Everything else is placed relative to it.
- **`Frame`** holds parts that stay square to the rails, such as the chassis and the axles.
- **`Body`** holds parts that sway on the springs, such as the walls, the floor and the seat.
- **`Wheels`** holds parts that spin. Each one spins about its own X axis, so line that axis up with the axle. A Cylinder's X axis is its length. Put the wheels' bottoms on the rail tops: the server works out the wheel size from how high the wheels sit.
- **One `Seat`**, anywhere in the cart. That is where the rider sits.
- **CanCollide** says which parts are solid once the cart crashes and tumbles. On the rails, every part passes through everything.

Lights, decals and anything else inside a part come along with it. The template's cart is 4.2 studs wide and 6.6 long. A much bigger cart needs bigger `Flings.HitBox` and `Crashes.CartLength` values, and a taller one a bigger `Tipping.CentreHeight`.

## The HUD

`StarterGui.CartHUD` is a super basic example HUD with one of everything the HUD script fills in. Restyle it, move things around, or delete it all and build your own. The HUD script finds things in it by name, anywhere inside it, so you can group them in frames however you like. Use any of these names and leave out the ones you don't want. Driving with the keys in `Settings.Controls` works with no HUD at all.

| Name | Make it a | What the script does with it |
|---|---|---|
| `Speed` | TextLabel | shows the speed in studs per second |
| `Time` | TextLabel | shows the ride time |
| `GForce` | TextLabel | shows the g-force, such as `1.2 g`, in `Hud.WarningColor` when it's past `HighG` or `LowG` |
| `State` | TextLabel | shows what the cart is doing (`AIRTIME!`, `TWO WHEELS!`, `WHEELSPIN`, `SKIDDING`), empty otherwise |
| `Toast` | TextLabel | shows the ride's messages, such as your finish time and why you crashed, for `Messages.ShowFor` seconds. Turn its Visible off so it only appears with a message |
| `Go`, `Back` | TextButton or ImageButton | drives and brakes while held |
| `NewCart`, `HopOut` | TextButton or ImageButton | gets a new cart, hops out |
| `Panel`, `Hint` | anything | shown only while you're in a cart, hidden otherwise |

Put everything that only matters while riding inside `Panel`. Labels keep the text colour you give them. Only `GForce` changes, to `Hud.WarningColor`, when the g-force is extreme. To use a ScreenGui with another name, change `Hud.Gui`.

## Obstacles

Carts are moved by the ride's script, not the physics engine, so carts only hit what is in the Folder `Workspace.Obstacles`. Put parts or models there.

The moment a cart touches one, the cart is flung, rider and all. It is pushed away from where they touched and thrown upwards, harder the harder they met. A sideways hit rolls it over. If it comes down with its wheels on the rails it bounces and carries on. Anywhere else it tumbles off the track with you still in it, the ride's `Flung` message says what hit you, and R gets you a new cart. A fling isn't a crash: it doesn't count on the leaderboard.

The name says how an obstacle moves. Capitals don't matter, and the word can be anywhere in the name:

| Name contains | Moves |
|---|---|
| `Slide` | back and forth along its own X axis |
| `Swing` | like a pendulum hanging from its top edge, out along its X axis and back |
| `Spin` | round its own Y axis, about its centre (a model: about its pivot) |
| anything else | stands still |

To tune one, put Value objects inside it (Insert > NumberValue or StringValue) with these names:

| Value | Type | What it does | Default |
|---|---|---|---|
| `Distance` | NumberValue | studs a Slide travels end to end | `Obstacles.SlideDistance` |
| `Angle` | NumberValue | degrees a Swing goes each way | `Obstacles.SwingAngle` |
| `Period` | NumberValue | seconds per cycle or turn | `Obstacles.Period`, Spin `Obstacles.SpinPeriod` |
| `Phase` | NumberValue | 0 to 1, to set obstacles out of step | 0 |
| `Motion` | StringValue | `Slide`, `Swing`, `Spin` or `None`, to override the name | |

A model moves about its pivot, so turn its pivot to aim a Slide or Swing. A bar spinning about its middle crosses the track twice a turn and leaves almost no gap to get through. One arm on a pivot at its end leaves plenty.

The server never moves obstacles. When the game starts, it reads each obstacle's settings and shares them with every player. Then it works out where each obstacle is from the time and checks the carts against that. Each player's client moves them the same way, on the same clock it draws the carts with, so a hit shows on screen where it happens.

> Use Value objects, not attributes. The generator can't read attributes in a place file yet, so a place with attributes added in Studio can't be used with `--points`.

## Make your own track

You need [Node](https://nodejs.org) 22.15 or newer, and nothing else: there's nothing to install. Reading Studio's autosave and opening files in Studio (`--points studio` and `--open`) work only on macOS. Everything else works anywhere Node does. If Studio isn't in `/Applications`, set `VORTEX_STUDIO_APP` to where it is.

1. In your place, `Workspace.TrackPoints` holds a part at each point of the track (the glowing balls), where the middle of the rails should go. Move them, delete them and add more.
   - They are named `1`, `2`, `3` … in riding order. Any name with a number in it works, and `2.5` goes between 2 and 3.
   - A part named `Finish` sets the finish line. Without one, the finish is 12 studs before the end.
2. Save the place, then generate:

   ```bash
   node build.mjs "My Ride.vrtx" --points "path/to/your place.vrtx"
   ```

   - On a Mac, `--points studio` reads Studio's autosave of the scene it has open instead. Studio autosaves about a minute after a change.
   - With no output name, it writes the `output` from [config/place.json](config/place.json).
   - An existing file is kept as `.bak`.
3. Open the result in Studio. 

The generator warns you about curves tighter than the template's (8 studs radius), slopes over 60° and a start on a slope. `node build.mjs --help` lists every option.

**What generating changes in your place:**

| | |
|---|---|
| Built again | the track, its supports and banking, and `TrackData` |
| Replaced with the files in [ride/](ride) | the five scripts: `CartRide`, `CartTrack`, `Obstacles`, `CartHUD` and `CartSmoother` |
| Kept, and new settings added | `Settings`. Your values stay. If this version of the template has settings your place doesn't, they're added with their defaults, and the generator lists them |
| Reset from the options | `Testing` (see [Testing](#testing-your-ride)) |
| Kept as they are | everything else: the cart, the HUD, obstacles, scenery, a moved Ride Button or spawn |

So if you change a script in Studio, copy it into `ride/` too, or the next generate puts the old one back. Settings you change in Studio are safe.

Adding new settings needs `Settings` to keep its shape: `return {`, then each group opening with `Name = {` on its own line, and each setting starting on a line of its own. If the generator can't read your `Settings`, it says so and leaves it as it is.

The generator also updates places made with older versions of this template. It moves the ride's modules into `ReplicatedStorage.CartRide`, and it adds `Station.Cart` and `Settings` if they're missing.

### Starting from scratch: config/

`node build.mjs` with no `--points` builds a whole new place from the files in [config/](config). `npm run template` remakes `Cart Ride Template.vrtx` this way.

| File | What it holds | Used |
|---|---|---|
| [track.json](config/track.json) | the template's track points and finish; how the track is built: rails, ties, the spine, supports, banking, the point markers; and the limits for the warnings | every build. With `--points`, the points come from your place instead |
| [cart.json](config/cart.json) | the cart: its wheels, frame and body parts | new places only |
| [place.json](config/place.json) | the output file, ground, spawn pad, station and obstacles | new places only (and `output` always) |
| [hud.json](config/hud.json) | the example HUD: each item's name, class, size, position and colours | new places only |
| [colors.json](config/colors.json) | the named colours the other files use, such as `"color": "purple"` | every build |

## Testing your ride

`ReplicatedStorage.CartRide.Testing` holds switches for test runs. Turn them on in Studio and press Play. Nothing needs rebuilding.

| Switch | What it does |
|---|---|
| `Report` | You drive, and the ride reports to Output every 2 seconds: distance, speed, throttle, what the cart is doing, the g-forces, how far it has tipped and whether you're seated. It also reports each crash, fling and wait. Each player's client adds a `[Smooth]` line: frames per second, how far behind the server carts are drawn, and how far the cart strayed from a steady glide. |
| `AutoRide` | The same reports, and every player is put in a cart that drives itself. It waits for moving obstacles to clear the track and slows for the end. After a crash or a fling off the track it gets a new cart. |
| `Ram` | With `AutoRide`, it drives straight into the obstacles instead of waiting, and goes round again after each finish, to test flings. |
| `StartAt` | With `AutoRide`, new carts appear this many studs along the track. 0 uses `Ride.SpawnDistance`. |

The generator sets them too: `--report`, `--self-test` (`AutoRide`), `--ram` and `--start=STUDS`. Generating without them turns them all off, so you can't ship a test copy by accident.

```bash
node build.mjs "Ride Test.vrtx" --points "My Ride.vrtx" --self-test
```

## How it works

| Script | What it does |
|---|---|
| [CartRide](ride/CartRide.server.luau) | Gives riders carts at the Ride Button. Simulates every cart along the track: the rails, the air, tipping, crashes and obstacles. Sends their motion to every player. Keeps the leaderboard |
| [CartTrack](ride/CartTrack.module.luau) | The track's smooth curve, from `TrackData`, and where each part of a cart goes for a given position, tip and sway |
| [Obstacles](ride/Obstacles.module.luau) | Where each obstacle is at any moment, and whether a cart touches it |
| [CartSmoother](ride/CartSmoother.client.luau) | Draws every cart and obstacle smoothly each frame, seats you, and moves the camera |
| [CartHUD](ride/CartHUD.client.luau) | Reads your keys and your HUD's buttons, and fills in your HUD |
| [Settings](ride/Settings.module.luau) | The values every script reads |

A cart on the rails is never handed to the physics engine. Physics hinges don't hold wheels on reliably, so the server rolls each cart along the track's curve itself. Its wheels turn on virtual axles at exactly the speed it rolls. Each step, the server:

1. works out the forces on the cart: gravity along the track, the motor or brakes (limited by grip), rolling resistance and air drag;
2. works out how hard the rails push back in turns and over hills. If they would have to pull the cart down, it flies;
3. works out the tipping torque, which can rock the cart onto two wheels or over the tipping point;
4. checks the cart against the buffers, other carts and the obstacles.

A cart in the air flies freely until it lands. A crashed cart is welded together, unanchored and handed to the physics engine.

`SendRate` times a second, the server sends every cart's state to every player over `CartState`: how far along the track it is, its speed, tip and sway, or its position and velocity while it flies. Each player's client keeps the last second of updates and draws every cart a little in the past, between two updates. It places the rider's character and camera in the same frame. The HUD reads the cart's `Speed`, `G`, `State`, `RideTime`, `Flung` and `Wrecked` attributes. Your keys go to the server over `CartControl`, and messages come back over `RideMessage`.

## Things to know about Studio

- Opening a file replaces the scene tab Studio has open. If that tab has unsaved changes, Studio asks whether to save them first.
- A scene with no `ProjectId` brings up "Create a game". **Not now** keeps it a local file. **Create game** puts it on your Vortex account.
- A playtest (Test > Play) runs in a second Studio window. Script output shows in the Output panel of Studio's main window.
- Studio only saves properties that differ from their defaults. A part with Anchored and CanCollide on has neither stored in the file.

## Tests

```bash
npm test
```

`npm test` checks these:
- The file format, against a real Studio file.
- Every setting the scripts use is in `Settings`, and every setting is used.
- A Settings merge keeps your values and adds new ones.
- Building a place works, and so does building it again from the points in that place.
- The test switches are set by the options.
- `Cart Ride Template.vrtx` is up to date.

## License

[MIT](LICENSE). Use it, change it and publish your own rides. This project isn't made by or affiliated with the makers of Vortex.
