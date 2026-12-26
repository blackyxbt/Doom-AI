// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {IntentRouter} from "../src/IntentRouter.sol";

interface IERC20 {
    function balanceOf(address) external view returns (uint256);
}

/// @notice Runs against a fork of any chain with a deployed Universal Router 2.1.2:
///   FORK_RPC_URL=<rpc> FORK_UNIVERSAL_ROUTER=0x... FORK_WETH=0x... forge test --match-contract Fork
/// Optional, for a real Uniswap Trading API route (see script/fetch-uniswap-calldata.mjs):
///   UNI_CALLDATA=0x3593564c... UNI_TOKEN_OUT=0x... UNI_AMOUNT_IN=... UNI_MIN_OUT=... UNI_SWAPPER=0x...
contract IntentRouterForkTest is Test {
    address WETH;
    address constant MSG_SENDER = address(1); // Universal Router ActionConstants.MSG_SENDER
    bytes1 constant WRAP_ETH = 0x0b;

    IntentRouter router;
    bool forked;

    function setUp() public {
        string memory rpc = vm.envOr("FORK_RPC_URL", string(""));
        if (bytes(rpc).length == 0) return;
        vm.createSelectFork(rpc);
        forked = true;
        WETH = vm.envAddress("FORK_WETH");
        router = new IntentRouter(vm.envAddress("FORK_UNIVERSAL_ROUTER"));
    }

    function test_fork_wrapEth_throughRealUniversalRouter() public {
        if (!forked) return vm.skip(true);
        address user = makeAddr("test-user");
        vm.deal(user, 1 ether);

        bytes[] memory inputs = new bytes[](1);
        inputs[0] = abi.encode(MSG_SENDER, uint256(0.25 ether)); // WRAP_ETH(recipient, amountMin)

        vm.prank(user);
        uint256 out = router.execute{value: 0.25 ether}(
            IntentRouter.Swap(address(0), 0.25 ether, WETH, 0.25 ether, user),
            abi.encodePacked(WRAP_ETH),
            inputs,
            block.timestamp + 60
        );

        assertEq(out, 0.25 ether);
        assertEq(IERC20(WETH).balanceOf(user), 0.25 ether);
        assertEq(IERC20(WETH).balanceOf(address(router)), 0);
        assertEq(address(router).balance, 0);
    }

    function test_fork_realUniswapApiCalldata() public {
        bytes memory data = vm.envOr("UNI_CALLDATA", bytes(""));
        if (!forked || data.length < 4) return vm.skip(true);
        address tokenOut = vm.envAddress("UNI_TOKEN_OUT");
        uint256 amountIn = vm.envUint("UNI_AMOUNT_IN");
        uint256 minOut = vm.envUint("UNI_MIN_OUT");
        address swapper = vm.envAddress("UNI_SWAPPER");

        (bytes memory commands, bytes[] memory inputs, uint256 deadline) = this.decodeExecute(data);
        vm.deal(swapper, amountIn + 1 ether);
        uint256 before = IERC20(tokenOut).balanceOf(swapper);

        vm.prank(swapper);
        uint256 out = router.execute{value: amountIn}(
            IntentRouter.Swap(address(0), amountIn, tokenOut, minOut, swapper), commands, inputs, deadline
        );

        assertGe(out, minOut);
        assertEq(IERC20(tokenOut).balanceOf(swapper) - before, out);
        assertEq(IERC20(tokenOut).balanceOf(address(router)), 0);
        assertEq(address(router).balance, 0);
        emit log_named_uint("tokenOut received", out);
    }

    /// @dev Strips the execute(bytes,bytes[],uint256) selector and decodes its arguments.
    function decodeExecute(bytes calldata data) external pure returns (bytes memory, bytes[] memory, uint256) {
        require(bytes4(data[:4]) == bytes4(0x3593564c), "not execute(bytes,bytes[],uint256)");
        return abi.decode(data[4:], (bytes, bytes[], uint256));
    }
}
